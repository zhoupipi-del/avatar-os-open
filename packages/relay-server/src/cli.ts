/**
 * cli —— AvatarOS Relay Server 独立启动入口
 *
 * 用法：
 *   RELAY_USERS='[{"userId":"demo","token":"demo-token","dailyQuota":200,"rpmLimit":20}]' \
 *   UPSTREAM_LLM_KEY=sk-... \
 *   node --experimental-strip-types src/cli.ts
 */

import { createRelayServer } from "./server";
import type { RelayUserPolicy } from "./auth-quota";

const port = Number(process.env.PORT ?? 8788);
const host = process.env.HOST ?? "0.0.0.0";
const upstreamLlmBaseUrl = process.env.UPSTREAM_LLM_BASE_URL ?? "https://api.deepseek.com";
const upstreamLlmKey = process.env.UPSTREAM_LLM_KEY ?? "";
const upstreamVoiceBaseUrl = process.env.UPSTREAM_VOICE_BASE_URL ?? "https://api.siliconflow.cn/v1";
const upstreamVoiceKey = process.env.UPSTREAM_VOICE_KEY ?? "";

let users: RelayUserPolicy[] = [];
try {
  const raw = process.env.RELAY_USERS;
  if (raw) {
    users = JSON.parse(raw) as RelayUserPolicy[];
  } else if (process.env.RELAY_DEFAULT_TOKEN) {
    users = [
      {
        userId: "default",
        token: process.env.RELAY_DEFAULT_TOKEN,
        dailyQuota: Number(process.env.RELAY_DAILY_QUOTA ?? 500),
        rpmLimit: Number(process.env.RELAY_RPM_LIMIT ?? 30),
      },
    ];
  }
} catch (err) {
  console.error("[relay-server] Failed to parse RELAY_USERS:", err);
  process.exit(1);
}

if (!upstreamLlmKey) {
  console.warn("[relay-server] Warning: UPSTREAM_LLM_KEY is empty.");
}
if (users.length === 0) {
  console.warn("[relay-server] Warning: No users configured (set RELAY_USERS or RELAY_DEFAULT_TOKEN).");
}

const server = createRelayServer({
  port,
  host,
  upstreamLlmBaseUrl,
  upstreamLlmKey,
  upstreamVoiceBaseUrl,
  upstreamVoiceKey,
  users,
});

server.listen(port, host, () => {
  console.log(`[relay-server] listening on http://${host}:${port} (users=${users.length})`);
});
