/**
 * Lightweight sliding-window rate limiter keyed by client sessionId or IP address.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxEvents: number;
  private readonly windowMs: number;

  constructor(maxEvents: number, windowMs: number) {
    this.maxEvents = maxEvents;
    this.windowMs = windowMs;
  }

  allow(key: string, nowMs = Date.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    while (list.length > 0 && list[0]! <= cutoff) {
      list.shift();
    }
    if (list.length >= this.maxEvents) {
      return false;
    }
    list.push(nowMs);
    return true;
  }

  clearKey(key: string): void {
    this.buckets.delete(key);
  }

  prune(nowMs = Date.now()): void {
    const cutoff = nowMs - this.windowMs;
    for (const [key, list] of this.buckets.entries()) {
      while (list.length > 0 && list[0]! <= cutoff) {
        list.shift();
      }
      if (list.length === 0) {
        this.buckets.delete(key);
      }
    }
  }
}
