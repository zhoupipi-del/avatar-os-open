import { afterEach, describe, expect, it } from "vitest";
import { createRelayServer } from "../src/server";
import { AuthQuotaManager } from "../src/auth-quota";
import { RemoteDropInHub } from "../src/remote-hub";

describe("AuthQuotaManager", () => {
  it("enforces Bearer auth, RPM rate limit, and daily quota", () => {
    let now = 1_000_000;
    const mgr = new AuthQuotaManager(
      [{ userId: "u1", token: "tok-1", dailyQuota: 3, rpmLimit: 2 }],
      () => now,
    );

    expect(mgr.checkAndConsume(undefined).status).toBe(401);
    expect(mgr.checkAndConsume("Bearer wrong").status).toBe(401);

    expect(mgr.checkAndConsume("Bearer tok-1").allowed).toBe(true);
    expect(mgr.checkAndConsume("Bearer tok-1").allowed).toBe(true);
    // 1 分钟内第 3 次触发 RPM=2 限流
    const rpmHit = mgr.checkAndConsume("Bearer tok-1");
    expect(rpmHit.allowed).toBe(false);
    expect(rpmHit.status).toBe(429);

    // 跨过 61 秒后 RPM 窗口重置，消耗第 3 次（当日最后 1 次配额）
    now += 61_000;
    const third = mgr.checkAndConsume("Bearer tok-1");
    expect(third.allowed).toBe(true);
    expect(third.remainingDaily).toBe(0);

    // 第 4 次触发每日配额上限
    now += 61_000;
    const dailyHit = mgr.checkAndConsume("Bearer tok-1");
    expect(dailyHit.allowed).toBe(false);
    expect(dailyHit.status).toBe(429);
  });
});

describe("RemoteDropInHub", () => {
  it("queues offline messages and flushes them immediately when subscriber connects", () => {
    const hub = new RemoteDropInHub();
    hub.push({ companionId: "void-1", senderName: "阿杰", text: "记得喝水", emotion: "happy" });
    hub.push({ companionId: "void-1", senderName: "阿杰", text: "早点休息" });

    const received: string[] = [];
    const unsub = hub.subscribe("void-1", (m) => received.push(m.text));
    expect(received).toEqual(["记得喝水", "早点休息"]);

    hub.push({ companionId: "void-1", senderName: "阿杰", text: "晚安" });
    expect(received).toEqual(["记得喝水", "早点休息", "晚安"]);
    unsub();
  });
});

describe("createRelayServer HTTP integration", () => {
  const servers: Array<ReturnType<typeof createRelayServer>> = [];

  afterEach(async () => {
    await Promise.all(
      servers.map(
        (s) =>
          new Promise<void>((resolve) => {
            s.close(() => resolve());
          }),
      ),
    );
    servers.length = 0;
  });

  it("proxies /v1/chat/completions with server-side key and handles /v1/remote/push -> poll", async () => {
    let capturedAuth = "";
    const server = createRelayServer({
      upstreamLlmBaseUrl: "https://api.deepseek.com",
      upstreamLlmKey: "sk-server-secret-never-sent-to-client",
      users: [{ userId: "alice", token: "user-tok-alice", dailyQuota: 100, rpmLimit: 60 }],
      fetchImpl: async (_url, init) => {
        capturedAuth = (init?.headers as Record<string, string>)?.Authorization ?? "";
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"speech":"Relay 在线"}' } }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    // 1. /health 无需鉴权
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);

    // 2. /v1/chat/completions 注入服务端真实 Key
    const chatRes = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { Authorization: "Bearer user-tok-alice", "Content-Type": "application/json" },
      body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: "hi" }] }),
    });
    expect(chatRes.status).toBe(200);
    expect(capturedAuth).toBe("Bearer sk-server-secret-never-sent-to-client");

    // 3. 远程上线推送与拉取
    const pushRes = await fetch(`${base}/v1/remote/push`, {
      method: "POST",
      headers: { Authorization: "Bearer user-tok-alice", "Content-Type": "application/json" },
      body: JSON.stringify({ companionId: "void", senderName: "阿杰", text: "我下班啦" }),
    });
    expect(pushRes.status).toBe(200);

    const pollRes = await fetch(`${base}/v1/remote/poll?companionId=void`, {
      headers: { Authorization: "Bearer user-tok-alice" },
    });
    const pollData = (await pollRes.json()) as { messages: Array<{ text: string }> };
    expect(pollData.messages.map((m) => m.text)).toEqual(["我下班啦"]);
  });
});
