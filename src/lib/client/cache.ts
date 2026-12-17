"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface CacheEntry<T = unknown> {
  data: T;
  fetchedAt: number;
  staleTimeMs: number;
}

let activeUserId: string | null = null;
const memoryCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<unknown>>();
const preloadedSessions = new Map<string, { data: unknown; storedAt: number }>();

/**
 * Bind client cache strictly to the currently authenticated userId.
 * Automatically clears previous user's personal cache on user switch.
 */
export function setClientCacheUser(userId: string | null): void {
  if (activeUserId && activeUserId !== userId) {
    clearUserClientCache();
  }
  activeUserId = userId;
}

export function getClientCacheUser(): string | null {
  return activeUserId;
}

function scopedKey(key: string): string {
  return `u:${activeUserId || "anon"}:${key}`;
}

export function getCachedValue<T>(key: string): { data: T; isFresh: boolean } | null {
  const entry = memoryCache.get(scopedKey(key));
  if (!entry) return null;
  const isFresh = Date.now() - entry.fetchedAt < entry.staleTimeMs;
  return { data: entry.data as T, isFresh };
}

export function setCachedValue<T>(key: string, data: T, staleTimeMs = 45_000): void {
  // Never store sensitive admin/recovery payloads in client cache
  if (key.startsWith("admin:") || key.includes("recovery")) return;
  memoryCache.set(scopedKey(key), {
    data,
    fetchedAt: Date.now(),
    staleTimeMs,
  });
}

export function invalidateCacheKeys(prefixes: string[]): void {
  const userPrefix = `u:${activeUserId || "anon"}:`;
  for (const k of Array.from(memoryCache.keys())) {
    if (!k.startsWith(userPrefix)) continue;
    const raw = k.slice(userPrefix.length);
    if (prefixes.some((p) => raw === p || raw.startsWith(`${p}:`) || raw.startsWith(`${p}?`))) {
      memoryCache.delete(k);
    }
  }
}

export function clearUserClientCache(): void {
  memoryCache.clear();
  inflightRequests.clear();
  preloadedSessions.clear();
  activeUserId = null;
}

export function setPreloadedSession(sessionId: string, payload: unknown): void {
  preloadedSessions.set(scopedKey(`session:${sessionId}`), {
    data: payload,
    storedAt: Date.now(),
  });
}

export function consumePreloadedSession<T>(sessionId: string): T | null {
  const k = scopedKey(`session:${sessionId}`);
  const hit = preloadedSessions.get(k);
  if (!hit) return null;
  preloadedSessions.delete(k);
  // Valid for 60s handoff
  if (Date.now() - hit.storedAt > 60_000) return null;
  return hit.data as T;
}

export class ClientFetchError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Deduplicated JSON fetch with timeout & auth-expiry handling.
 */
export async function fetchJsonDedup<T>(
  cacheKey: string,
  url: string,
  options: { staleTimeMs?: number; force?: boolean; timeoutMs?: number } = {}
): Promise<T> {
  const { staleTimeMs = 45_000, force = false, timeoutMs = 15_000 } = options;
  const fullKey = scopedKey(cacheKey);

  if (!force) {
    const cached = memoryCache.get(fullKey);
    if (cached && Date.now() - cached.fetchedAt < cached.staleTimeMs) {
      return cached.data as T;
    }
  }

  const existing = inflightRequests.get(fullKey);
  if (existing) {
    return existing as Promise<T>;
  }

  const promise = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        credentials: "same-origin",
      });

      if (res.status === 401 || res.status === 403) {
        clearUserClientCache();
        if (typeof window !== "undefined" && res.status === 401) {
          window.location.assign("/");
        }
        throw new ClientFetchError(
          res.status === 401 ? "登录状态已失效，请重新登录" : "无权访问该资源",
          res.status
        );
      }

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new ClientFetchError(
          (json && typeof json.error === "string" && json.error) || "请求失败，请稍后重试",
          res.status
        );
      }

      setCachedValue(cacheKey, json, staleTimeMs);
      return json as T;
    } catch (err) {
      if (err instanceof ClientFetchError) throw err;
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ClientFetchError("请求超时，请检查网络连接后重试", 408);
      }
      throw new ClientFetchError("网络连接波动，请稍后重试", 0);
    } finally {
      window.clearTimeout(timer);
      inflightRequests.delete(fullKey);
    }
  })();

  inflightRequests.set(fullKey, promise);
  return promise;
}

/**
 * Stale-while-revalidate resource hook:
 * - Instant render from cache on repeat page visits (0ms!)
 * - Deduplicates concurrent/StrictMode requests
 * - Monotonic request sequence guard prevents stale responses from overwriting fresh data
 * - Background refresh failure NEVER wipes out already-displayed valid data!
 */
export function useCachedResource<T>(
  cacheKey: string | null,
  url: string | null,
  options: {
    staleTimeMs?: number;
    enabled?: boolean;
  } = {}
) {
  const { staleTimeMs = 45_000, enabled = true } = options;

  const initialHit = cacheKey ? getCachedValue<T>(cacheKey) : null;
  const [data, setData] = useState<T | null>(initialHit?.data ?? null);
  const [loading, setLoading] = useState<boolean>(Boolean(enabled && cacheKey && !initialHit));
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [backgroundError, setBackgroundError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const dataRef = useRef<T | null>(data);
  dataRef.current = data;

  const runFetch = useCallback(
    async (force = false) => {
      if (!enabled || !cacheKey || !url) return;

      const hit = getCachedValue<T>(cacheKey);
      if (hit) {
        setData(hit.data);
        dataRef.current = hit.data;
        setLoading(false);
        setError(null);
        if (hit.isFresh && !force) {
          setBackgroundError(null);
          return;
        }
      }

      const seq = ++reqSeqRef.current;
      const hasExistingData = Boolean(dataRef.current || hit?.data);
      if (hasExistingData) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      setBackgroundError(null);

      try {
        const fresh = await fetchJsonDedup<T>(cacheKey, url, { staleTimeMs, force });
        if (seq !== reqSeqRef.current) return; // Ignore superseded response
        setData(fresh);
        dataRef.current = fresh;
        setError(null);
        setBackgroundError(null);
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        const msg = err instanceof Error ? err.message : "网络连接异常，请稍后重试";
        if (err instanceof ClientFetchError && (err.status === 401 || err.status === 403)) {
          setData(null);
          setError(msg);
        } else if (dataRef.current) {
          // Preserve valid displayed data on transient background refresh error!
          setBackgroundError(msg);
        } else {
          setError(msg);
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [cacheKey, url, enabled, staleTimeMs]
  );

  useEffect(() => {
    // Sync immediately from cache if key changed
    if (cacheKey) {
      const hit = getCachedValue<T>(cacheKey);
      if (hit) {
        setData(hit.data);
        dataRef.current = hit.data;
        setLoading(false);
        setError(null);
      }
    }
    runFetch(false);
  }, [cacheKey, runFetch]);

  const mutate = useCallback(
    (updater: T | ((prev: T | null) => T | null)) => {
      setData((prev) => {
        const next =
          typeof updater === "function" ? (updater as (p: T | null) => T | null)(prev) : updater;
        dataRef.current = next;
        if (cacheKey && next !== null) {
          setCachedValue(cacheKey, next, staleTimeMs);
        }
        return next;
      });
    },
    [cacheKey, staleTimeMs]
  );

  const refetch = useCallback(() => runFetch(true), [runFetch]);

  return {
    data,
    loading,
    refreshing,
    error,
    backgroundError,
    refetch,
    mutate,
  };
}

/**
 * Background prefetch helper (only for high-probability next routes).
 */
export function prefetchResource(cacheKey: string, url: string, staleTimeMs = 45_000): void {
  if (!activeUserId) return;
  const hit = getCachedValue(cacheKey);
  if (hit?.isFresh) return;
  fetchJsonDedup(cacheKey, url, { staleTimeMs }).catch(() => {
    // Silent prefetch failure
  });
}
