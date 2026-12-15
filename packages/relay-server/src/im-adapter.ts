export type ImPlatform = "telegram" | "feishu" | "discord";

export interface NormalizedImMessage {
  platform: ImPlatform;
  channelId: string;
  userId: string;
  text: string;
  timestamp: number;
}

export function normalizeImWebhook(
  platform: ImPlatform,
  payload: Record<string, unknown>,
): NormalizedImMessage | null {
  if (platform === "telegram") {
    const msg = payload.message as Record<string, unknown> | undefined;
    const text = typeof msg?.text === "string" ? msg.text.trim() : "";
    if (!text) return null;
    const chat = msg?.chat as Record<string, unknown> | undefined;
    const from = msg?.from as Record<string, unknown> | undefined;
    return {
      platform,
      channelId: String(chat?.id ?? "unknown"),
      userId: String(from?.id ?? "unknown"),
      text,
      timestamp: Date.now(),
    };
  }

  if (platform === "feishu") {
    const event = payload.event as Record<string, unknown> | undefined;
    const message = event?.message as Record<string, unknown> | undefined;
    const content = typeof message?.content === "string" ? message.content : "";
    let text = content;
    try {
      const parsed = JSON.parse(content) as { text?: string };
      if (typeof parsed.text === "string") text = parsed.text;
    } catch {
      // plain text fallback
    }
    if (!text.trim()) return null;
    return {
      platform,
      channelId: String(message?.chat_id ?? "unknown"),
      userId: String((event?.sender as Record<string, unknown> | undefined)?.sender_id ?? "unknown"),
      text: text.trim(),
      timestamp: Date.now(),
    };
  }

  if (platform === "discord") {
    const text = typeof payload.content === "string" ? payload.content.trim() : "";
    if (!text) return null;
    return {
      platform,
      channelId: String(payload.channel_id ?? "unknown"),
      userId: String((payload.author as Record<string, unknown> | undefined)?.id ?? "unknown"),
      text,
      timestamp: Date.now(),
    };
  }

  return null;
}
