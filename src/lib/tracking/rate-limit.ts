interface RateEntry {
  count: number;
  resetAt: number;
}

const store = new Map<string, RateEntry>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-memory sliding window rate limiter for auth endpoints (login, register, recover).
 * Protects against brute-force attempts on serverless & Node instances.
 */
export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowSeconds: number,
  nowMs = Date.now()
): RateLimitResult {
  // Periodic pruning
  if (store.size > 5000) {
    for (const [k, v] of store.entries()) {
      if (v.resetAt <= nowMs) store.delete(k);
    }
  }

  const existing = store.get(key);
  if (!existing || existing.resetAt <= nowMs) {
    store.set(key, { count: 1, resetAt: nowMs + windowSeconds * 1000 });
    return { allowed: true, remaining: maxAttempts - 1, retryAfterSeconds: 0 };
  }

  if (existing.count >= maxAttempts) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - existing.count),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimit(key: string): void {
  store.delete(key);
}
