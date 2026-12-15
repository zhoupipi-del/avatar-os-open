/**
 * remote-hub —— 远程「上线」消息中心
 *
 * 场景：你在手机/网页端发送一句话（可附带情绪/动作），经中转服务端推送到目标桌面端；
 * 若桌面端当前在线（SSE 已连接），立即实时送达并让 3D 角色开口说出来；
 * 若桌面端暂时离线，消息缓存在队列中（最多保留 50 条 / 24 小时），上线拉取后立即送达。
 */

export interface RemoteDropInMessage {
  readonly id: string;
  readonly companionId: string;
  readonly senderName: string;
  readonly text: string;
  readonly emotion?: "neutral" | "happy" | "sad" | "thinking" | "curious" | "tired";
  readonly intent?: string;
  readonly createdAt: number;
}

export type RemoteSubscriber = (msg: RemoteDropInMessage) => void;

export class RemoteDropInHub {
  private readonly queues = new Map<string, RemoteDropInMessage[]>();
  private readonly subscribers = new Map<string, Set<RemoteSubscriber>>();
  private seq = 1;

  push(input: Omit<RemoteDropInMessage, "id" | "createdAt">): RemoteDropInMessage {
    const msg: RemoteDropInMessage = {
      id: `rm-${Date.now()}-${this.seq++}`,
      companionId: input.companionId.trim() || "default",
      senderName: input.senderName.trim() || "Ta",
      text: input.text.trim().slice(0, 200),
      ...(input.emotion ? { emotion: input.emotion } : {}),
      ...(input.intent ? { intent: input.intent } : {}),
      createdAt: Date.now(),
    };

    const subs = this.subscribers.get(msg.companionId);
    if (subs && subs.size > 0) {
      subs.forEach((fn) => {
        try {
          fn(msg);
        } catch {
          // ignore broken subscriber
        }
      });
      return msg;
    }

    const q = this.queues.get(msg.companionId) ?? [];
    q.push(msg);
    if (q.length > 50) q.shift();
    this.queues.set(msg.companionId, q);
    return msg;
  }

  poll(companionId: string): RemoteDropInMessage[] {
    const id = companionId.trim() || "default";
    const q = this.queues.get(id) ?? [];
    this.queues.delete(id);
    const cutoff = Date.now() - 24 * 3_600_000;
    return q.filter((m) => m.createdAt >= cutoff);
  }

  subscribe(companionId: string, fn: RemoteSubscriber): () => void {
    const id = companionId.trim() || "default";
    let set = this.subscribers.get(id);
    if (!set) {
      set = new Set();
      this.subscribers.set(id, set);
    }
    set.add(fn);

    // 订阅建立后立即冲刷离线期间积压的消息
    const pending = this.poll(id);
    for (const msg of pending) {
      try {
        fn(msg);
      } catch {
        // ignore
      }
    }

    return () => {
      set?.delete(fn);
      if (set && set.size === 0) {
        this.subscribers.delete(id);
      }
    };
  }
}
