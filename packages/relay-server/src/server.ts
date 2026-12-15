/**
 * server —— AvatarOS Open Edition 中转网关服务端
 *
 * 公开运营核心基础设施：
 *   1. 客户端只需配置 Relay URL + 用户专属 Bearer Token，绝不在客户端保存任何上游 sk- 密钥；
 *   2. 统一鉴权、RPM 限流、每日配额统计；
 *   3. 透传 OpenAI 兼容 /v1/chat/completions（含 SSE 流式）、/v1/audio/speech、/v1/audio/transcriptions；
 *   4. 提供「远程上线」推送与实时 SSE 订阅端点（/v1/remote/push & /v1/remote/stream）。
 */

import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { URL } from "node:url";
import { AuthQuotaManager, type RelayUserPolicy } from "./auth-quota";
import { RemoteDropInHub } from "./remote-hub";

export interface RelayServerConfig {
  readonly port?: number;
  readonly host?: string;
  readonly upstreamLlmBaseUrl: string;
  readonly upstreamLlmKey: string;
  readonly upstreamVoiceBaseUrl?: string;
  readonly upstreamVoiceKey?: string;
  readonly users: readonly RelayUserPolicy[];
  readonly fetchImpl?: typeof fetch;
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function joinUrl(base: string, path: string): string {
  return `${base.trim().replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

export function createRelayServer(config: RelayServerConfig) {
  const auth = new AuthQuotaManager(config.users);
  const remoteHub = new RemoteDropInHub();
  const fetchImpl = config.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));

  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      });
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/health") {
      sendJson(res, 200, { ok: true, service: "avatar-os-relay", version: "0.1.0" });
      return;
    }

    // 除 /health 外，所有接口均需 Bearer Token 鉴权
    const authHeader = req.headers.authorization;
    const check = auth.checkAndConsume(authHeader);
    if (!check.allowed || !check.user) {
      sendJson(res, check.status ?? 401, { error: { message: check.reason ?? "Unauthorized" } });
      return;
    }

    if (req.method === "GET" && pathname === "/v1/models") {
      sendJson(res, 200, {
        object: "list",
        data: [{ id: "avatar-relay-default", object: "model", owned_by: "avatar-os-relay" }],
      });
      return;
    }

    if (req.method === "GET" && pathname === "/v1/quota") {
      const usage = auth.getUsage(check.user.userId);
      sendJson(res, 200, {
        userId: check.user.userId,
        dailyQuota: check.user.dailyQuota,
        usedToday: usage.used,
        remainingDaily: check.remainingDaily ?? 0,
        day: usage.day,
      });
      return;
    }

    // ─── 远程「上线」推送与订阅 ───
    if (req.method === "POST" && pathname === "/v1/remote/push") {
      try {
        const raw = await readBody(req);
        const body = JSON.parse(raw.toString("utf-8")) as {
          companionId?: string;
          senderName?: string;
          text?: string;
          emotion?: "neutral" | "happy" | "sad" | "thinking" | "curious" | "tired";
          intent?: string;
        };
        if (!body.text || !body.text.trim()) {
          sendJson(res, 400, { error: { message: "text is required" } });
          return;
        }
        const msg = remoteHub.push({
          companionId: body.companionId ?? check.user.userId,
          senderName: body.senderName ?? check.user.userId,
          text: body.text,
          emotion: body.emotion,
          intent: body.intent,
        });
        sendJson(res, 200, { ok: true, message: msg });
      } catch {
        sendJson(res, 400, { error: { message: "Invalid JSON body" } });
      }
      return;
    }

    if (req.method === "GET" && pathname === "/v1/remote/poll") {
      const companionId = url.searchParams.get("companionId") || check.user.userId;
      const messages = remoteHub.poll(companionId);
      sendJson(res, 200, { messages });
      return;
    }

    if (req.method === "GET" && pathname === "/v1/remote/stream") {
      const companionId = url.searchParams.get("companionId") || check.user.userId;
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Access-Control-Allow-Origin": "*",
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ companionId })}\n\n`);
      const unsub = remoteHub.subscribe(companionId, (msg) => {
        res.write(`event: dropin\ndata: ${JSON.stringify(msg)}\n\n`);
      });
      const heartbeat = setInterval(() => {
        res.write(": keepalive\n\n");
      }, 20_000);
      req.on("close", () => {
        clearInterval(heartbeat);
        unsub();
      });
      return;
    }

    // ─── 上游大模型 / 语音代理 ───
    if (req.method === "POST" && pathname === "/v1/chat/completions") {
      await proxyUpstream(req, res, {
        targetUrl: joinUrl(config.upstreamLlmBaseUrl, "chat/completions"),
        apiKey: config.upstreamLlmKey,
        fetchImpl,
      });
      return;
    }

    if (req.method === "POST" && (pathname === "/v1/audio/speech" || pathname === "/v1/audio/transcriptions")) {
      const voiceBase = config.upstreamVoiceBaseUrl?.trim() || config.upstreamLlmBaseUrl;
      const voiceKey = config.upstreamVoiceKey?.trim() || config.upstreamLlmKey;
      const subPath = pathname.replace(/^\/v1\//, "");
      await proxyUpstream(req, res, {
        targetUrl: joinUrl(voiceBase, subPath),
        apiKey: voiceKey,
        fetchImpl,
      });
      return;
    }

    sendJson(res, 404, { error: { message: `Unknown route: ${pathname}` } });
  });

  return server;
}

async function proxyUpstream(
  req: IncomingMessage,
  res: ServerResponse,
  opts: { targetUrl: string; apiKey: string; fetchImpl: typeof fetch },
): Promise<void> {
  try {
    const body = await readBody(req);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${opts.apiKey}`,
    };
    if (req.headers["content-type"]) {
      headers["Content-Type"] = req.headers["content-type"];
    }
    const upstreamRes = await opts.fetchImpl(opts.targetUrl, {
      method: "POST",
      headers,
      body: body.byteLength > 0 ? (body as unknown as BodyInit) : undefined,
    });

    const contentType = upstreamRes.headers.get("content-type") ?? "application/json";
    res.writeHead(upstreamRes.status, {
      "Content-Type": contentType,
      "Access-Control-Allow-Origin": "*",
    });

    if (upstreamRes.body) {
      const reader = upstreamRes.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
    } else {
      const buf = Buffer.from(await upstreamRes.arrayBuffer());
      res.end(buf);
    }
  } catch (err) {
    sendJson(res, 502, {
      error: { message: err instanceof Error ? err.message : "Upstream proxy error" },
    });
  }
}
