import { ApiError } from './errors.js';

// Fixed-window counter per key.
// shortcut: in memory, so limits are per process; use a shared store (Redis) when running >1 instance.
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; n: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  // Counts one hit. Returns seconds to wait when over `limit` per minute, else 0.
  hit(key: string, limit: number): number {
    const t = this.now();
    if (this.windows.size > 10_000)
      for (const [k, w] of this.windows)
        if (t - w.start >= 60_000) this.windows.delete(k);
    const w = this.windows.get(key);
    if (!w || t - w.start >= 60_000) {
      this.windows.set(key, { start: t, n: 1 });
      return 0;
    }
    w.n += 1;
    return w.n > limit ? Math.ceil((w.start + 60_000 - t) / 1000) : 0;
  }

  enforce(key: string, limit: number): number {
    const wait = this.hit(key, limit);
    if (wait)
      throw new ApiError(
        429,
        'RATE_LIMITED',
        `Rate limit exceeded; retry in ${wait}s`,
      );
    return wait;
  }
}
