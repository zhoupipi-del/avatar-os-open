/**
 * remote-dropin —— 桌面端「远程上线」接收客户端
 *
 * 定期向 Relay 服务端轮询（/v1/remote/poll）属于当前 companionId 的远程消息，
 * 收到后让桌面 3D 角色立即做出对应表情/动作并开口说出。
 */

export interface RemoteDropInPayload {
  readonly id: string;
  readonly companionId: string;
  readonly senderName: string;
  readonly text: string;
  readonly emotion?: "neutral" | "happy" | "sad" | "thinking" | "curious" | "tired";
  readonly intent?: string;
  readonly createdAt: number;
}

export interface RemoteDropInClientOptions {
  readonly getConfig: () => {
    readonly enabled: boolean;
    readonly baseUrl: string;
    readonly token: string;
    readonly companionId: string;
  };
  readonly onMessage: (msg: RemoteDropInPayload) => void;
  readonly fetchImpl?: typeof fetch;
  readonly intervalMs?: number;
}

function normalizeRelayRoot(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "").replace(/\/v1$/, "");
}

export class RemoteDropInClient {
  private readonly fetchImpl: typeof fetch;
  private readonly intervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private readonly seenIds = new Set<string>();

  constructor(private readonly opts: RemoteDropInClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.intervalMs = opts.intervalMs ?? 8_000;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.pollOnce(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async pollOnce(): Promise<number> {
    if (this.busy) return 0;
    const cfg = this.opts.getConfig();
    if (!cfg.enabled || !cfg.baseUrl.trim() || !cfg.token.trim()) return 0;

    this.busy = true;
    try {
      const root = normalizeRelayRoot(cfg.baseUrl);
      const cid = encodeURIComponent(cfg.companionId.trim() || "default");
      const res = await this.fetchImpl(`${root}/v1/remote/poll?companionId=${cid}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${cfg.token.trim()}` },
      });
      if (!res.ok) return 0;
      const data = (await res.json()) as { messages?: RemoteDropInPayload[] };
      const list = Array.isArray(data.messages) ? data.messages : [];
      let delivered = 0;
      for (const msg of list) {
        if (!msg?.id || this.seenIds.has(msg.id) || !msg.text?.trim()) continue;
        this.seenIds.add(msg.id);
        if (this.seenIds.size > 200) {
          const first = this.seenIds.values().next().value;
          if (first) this.seenIds.delete(first);
        }
        this.opts.onMessage(msg);
        delivered += 1;
      }
      return delivered;
    } catch {
      return 0;
    } finally {
      this.busy = false;
    }
  }
}
