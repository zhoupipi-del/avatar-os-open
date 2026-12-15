import { describe, expect, it } from "vitest";
import { normalizeImWebhook } from "../src/im-adapter";

describe("normalizeImWebhook", () => {
  it("normalizes Telegram webhook messages", () => {
    const res = normalizeImWebhook("telegram", {
      message: { text: "早安", chat: { id: 101 }, from: { id: 202 } },
    });
    expect(res?.platform).toBe("telegram");
    expect(res?.text).toBe("早安");
    expect(res?.channelId).toBe("101");
  });

  it("normalizes Feishu JSON text content", () => {
    const res = normalizeImWebhook("feishu", {
      event: {
        message: { chat_id: "oc_123", content: JSON.stringify({ text: "在吗" }) },
        sender: { sender_id: "ou_456" },
      },
    });
    expect(res?.platform).toBe("feishu");
    expect(res?.text).toBe("在吗");
  });
});
