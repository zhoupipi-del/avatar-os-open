/**
 * auth-quota —— 公开运营级鉴权、滑动窗口限流与每日配额控制
 *
 * - 支持多租户 Bearer Token 映射（token -> userId / role / dailyLimit）。
 * - 滑动窗口限流（RPM: Requests Per Minute）防止恶意刷接口。
 * - 每日请求配额（按自然日自动重置），超限返回 HTTP 429。
 */

export interface RelayUserPolicy {
  readonly userId: string;
  readonly token: string;
  readonly dailyQuota: number;
  readonly rpmLimit: number;
}

export interface QuotaCheckResult {
  readonly allowed: boolean;
  readonly status?: 401 | 429;
  readonly reason?: string;
  readonly remainingDaily?: number;
}

export class AuthQuotaManager {
  private readonly byToken = new Map<string, RelayUserPolicy>();
  private readonly dailyUsage = new Map<string, { day: string; count: number }>();
  private readonly rpmWindows = new Map<string, number[]>();
  private readonly now: () => number;

  constructor(users: readonly RelayUserPolicy[], now: () => number = () => Date.now()) {
    this.now = now;
    for (const u of users) {
      if (u.token.trim()) {
        this.byToken.set(u.token.trim(), u);
      }
    }
  }

  private dayKey(ts: number): string {
    const d = new Date(ts);
    return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
  }

  authenticate(authHeader: string | undefined): RelayUserPolicy | null {
    if (!authHeader) return null;
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match?.[1]) return null;
    return this.byToken.get(match[1].trim()) ?? null;
  }

  checkAndConsume(authHeader: string | undefined): QuotaCheckResult & { user?: RelayUserPolicy } {
    const user = this.authenticate(authHeader);
    if (!user) {
      return { allowed: false, status: 401, reason: "Invalid or missing Bearer token" };
    }

    const ts = this.now();
    // 1. 滑动窗口 RPM 检查（60 秒内请求数）
    const windowStart = ts - 60_000;
    const stamps = (this.rpmWindows.get(user.userId) ?? []).filter((t) => t > windowStart);
    if (stamps.length >= user.rpmLimit) {
      this.rpmWindows.set(user.userId, stamps);
      return {
        allowed: false,
        status: 429,
        reason: `Rate limit exceeded (${user.rpmLimit} req/min)`,
        user,
      };
    }

    // 2. 每日配额检查
    const today = this.dayKey(ts);
    const usage = this.dailyUsage.get(user.userId);
    const currentCount = usage && usage.day === today ? usage.count : 0;
    if (currentCount >= user.dailyQuota) {
      return {
        allowed: false,
        status: 429,
        reason: `Daily quota exceeded (${user.dailyQuota} req/day)`,
        remainingDaily: 0,
        user,
      };
    }

    stamps.push(ts);
    this.rpmWindows.set(user.userId, stamps);
    this.dailyUsage.set(user.userId, { day: today, count: currentCount + 1 });

    return {
      allowed: true,
      remainingDaily: Math.max(0, user.dailyQuota - (currentCount + 1)),
      user,
    };
  }

  getUsage(userId: string): { used: number; day: string } {
    const today = this.dayKey(this.now());
    const usage = this.dailyUsage.get(userId);
    if (!usage || usage.day !== today) {
      return { used: 0, day: today };
    }
    return { used: usage.count, day: today };
  }
}
