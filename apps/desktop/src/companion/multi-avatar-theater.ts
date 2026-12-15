/**
 * multi-avatar-theater —— 多角色同屏互动（「桌面小剧场」模式）
 *
 * 允许在主 3D 角色旁挂载一个轻量级副角色（如桌面小宠物/吐槽搭子 "Paimon-Lite"），
 * 当主角色说话或用户发消息时，副角色会按概率接话、捧哏或卖萌，营造双人陪伴的趣味感。
 */

export interface TheaterPeerConfig {
  readonly enabled: boolean;
  readonly peerName: string;
  readonly peerEmoji: string;
}

export interface TheaterBanter {
  readonly peerName: string;
  readonly peerEmoji: string;
  readonly text: string;
  readonly at: number;
}

const BANTER_RULES: ReadonlyArray<{ readonly pattern: RegExp; readonly replies: readonly string[] }> = [
  {
    pattern: /累|困|加班|好晚|熬夜/,
    replies: ["对呀对呀，快去休息吧！", "我在旁边监督你合上电脑哦~"],
  },
  {
    pattern: /开心|哈哈|太棒|成功|搞定/,
    replies: ["好耶！我也跟着开心起来了！", "不愧是你，太厉害啦~"],
  },
  {
    pattern: /吃|饿|晚饭|午饭|喝水/,
    replies: ["记得多喝温水，别光顾着忙~", "我也想蹭一口！"],
  },
];

const DEFAULT_REPLIES = [
  "嗯嗯，我在旁边认真听着呢！",
  "说得真好呀~",
  "（默默点头表示赞同）",
];

export class MultiAvatarTheater {
  private config: TheaterPeerConfig = {
    enabled: false,
    peerName: "小团子",
    peerEmoji: "🐣",
  };
  private lastBanterAt = 0;
  private readonly listeners = new Set<(b: TheaterBanter) => void>();

  setConfig(patch: Partial<TheaterPeerConfig>): void {
    this.config = { ...this.config, ...patch };
  }

  getConfig(): TheaterPeerConfig {
    return this.config;
  }

  subscribe(fn: (b: TheaterBanter) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * 监听主角色刚说的话，若开启了小剧场且冷却期已过，生成一条副角色捧哏/接话。
   */
  reactToMainSpeech(mainSpeech: string, now = Date.now()): TheaterBanter | null {
    if (!this.config.enabled || !mainSpeech.trim()) return null;
    if (now - this.lastBanterAt < 25_000) return null;

    let pool: readonly string[] = DEFAULT_REPLIES;
    for (const rule of BANTER_RULES) {
      if (rule.pattern.test(mainSpeech)) {
        pool = rule.replies;
        break;
      }
    }
    const text = pool[Math.floor(now % pool.length)]!;
    this.lastBanterAt = now;
    const banter: TheaterBanter = {
      peerName: this.config.peerName,
      peerEmoji: this.config.peerEmoji,
      text,
      at: now,
    };
    this.listeners.forEach((fn) => fn(banter));
    return banter;
  }
}

export const multiAvatarTheater = new MultiAvatarTheater();
