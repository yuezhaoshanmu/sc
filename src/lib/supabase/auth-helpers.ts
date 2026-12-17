import crypto from "crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { RESERVED_USERNAMES } from "../constants";
import type { ProfileRecord } from "../types";
import { createAdminSupabaseClient } from "./admin";
import { createServerSupabaseClient } from "./server";

const USERNAME_REGEX = /^[\u4e00-\u9fa5A-Za-z0-9_]{2,20}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().normalize("NFKC").toLowerCase();
}

export function validateUsername(
  raw: string,
  options: { allowReservedAdmin?: boolean } = {}
): { valid: boolean; error?: string; cleaned: string; normalized: string } {
  const cleaned = raw.trim().normalize("NFKC");
  const normalized = cleaned.toLowerCase();

  if (cleaned.length < 2 || cleaned.length > 20) {
    return {
      valid: false,
      error: "用户名长度需为 2—20 个字符",
      cleaned,
      normalized,
    };
  }

  if (!USERNAME_REGEX.test(cleaned)) {
    return {
      valid: false,
      error: "用户名仅支持中文、英文字母、数字和下划线",
      cleaned,
      normalized,
    };
  }

  const reservedAdmin = (process.env.INITIAL_ADMIN_USERNAME || "missa").trim().toLowerCase();
  if (
    !options.allowReservedAdmin &&
    (normalized === reservedAdmin || RESERVED_USERNAMES.has(normalized))
  ) {
    return {
      valid: false,
      error: "该用户名为系统保留名称，不可注册",
      cleaned,
      normalized,
    };
  }

  return { valid: true, cleaned, normalized };
}

export function validatePassword(password: string): { valid: boolean; error?: string } {
  if (!password || password.length < 8) {
    return { valid: false, error: "密码长度至少为 8 位" };
  }
  if (password.length > 128) {
    return { valid: false, error: "密码长度不能超过 128 位" };
  }
  return { valid: true };
}

/**
 * Deterministic internal identity mapping for Supabase Auth (pure username login without email UI).
 */
export function usernameToInternalEmail(normalizedUsername: string): string {
  const domain = (process.env.AUTH_INTERNAL_EMAIL_DOMAIN || "users.lexi.internal").trim();
  const digest = crypto.createHash("sha256").update(normalizedUsername, "utf8").digest("hex").slice(0, 32);
  return `u_${digest}@${domain}`;
}

export interface AuthSessionContext {
  userId: string;
  profile: ProfileRecord;
  role: "user" | "admin";
}

interface CachedAuthEntry {
  ctx: AuthSessionContext;
  expiresAt: number;
}

const g = globalThis as unknown as {
  __lexiAuthCache?: Map<string, CachedAuthEntry>;
  __lexiAuthInflight?: Map<string, Promise<AuthSessionContext | null>>;
};

const authCache: Map<string, CachedAuthEntry> =
  g.__lexiAuthCache ?? (g.__lexiAuthCache = new Map());
const authInflight: Map<string, Promise<AuthSessionContext | null>> =
  g.__lexiAuthInflight ?? (g.__lexiAuthInflight = new Map());

const AUTH_CACHE_TTL_MS = 60_000;
const AUTH_CACHE_MAX_SIZE = 500;

/**
 * Extracts raw Supabase access_token (if present) from SSR cookies so we can key our
 * short-lived server-side verification cache by SHA-256(exact verified access_token).
 */
function extractAccessTokenFromCookies(
  cookieList: Array<{ name: string; value: string }>
): { token: string; expMs: number | null } | null {
  const authCookies = cookieList.filter(
    (c) => c.name.startsWith("sb-") && c.name.includes("-auth-token")
  );
  if (authCookies.length === 0) return null;

  // Handle single cookie or chunked cookies (.0, .1, ...)
  const baseCookie = authCookies.find((c) => c.name.endsWith("-auth-token"));
  let raw = "";
  if (baseCookie) {
    raw = baseCookie.value;
  } else {
    const chunks = authCookies
      .filter((c) => /\.\d+$/.test(c.name))
      .sort((a, b) => Number(a.name.split(".").pop()) - Number(b.name.split(".").pop()));
    raw = chunks.map((c) => c.value).join("");
  }
  if (!raw) return null;

  try {
    let decoded = raw;
    if (decoded.startsWith("base64-")) {
      decoded = Buffer.from(decoded.slice(7), "base64").toString("utf8");
    } else if (decoded.startsWith("%")) {
      decoded = decodeURIComponent(decoded);
    }
    const parsed = JSON.parse(decoded) as { access_token?: string; expires_at?: number };
    const token = typeof parsed?.access_token === "string" ? parsed.access_token : "";
    if (!token) return null;

    let expMs: number | null =
      typeof parsed.expires_at === "number" ? parsed.expires_at * 1000 : null;
    if (!expMs) {
      const parts = token.split(".");
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
          exp?: number;
        };
        if (typeof payload.exp === "number") expMs = payload.exp * 1000;
      }
    }
    return { token, expMs };
  } catch {
    return null;
  }
}

export function invalidateUserAuthCache(userId?: string): void {
  if (!userId) {
    authCache.clear();
    return;
  }
  for (const [k, entry] of authCache.entries()) {
    if (entry.ctx.userId === userId) {
      authCache.delete(k);
    }
  }
}

async function resolveUserContextUncached(
  cacheKey: string | null,
  expMs: number | null
): Promise<AuthSessionContext | null> {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    if (cacheKey) authCache.delete(cacheKey);
    return null;
  }

  const admin = createAdminSupabaseClient();
  const [{ data: profile }, { data: roleRow }] = await Promise.all([
    admin
      .from("profiles")
      .select(
        "id, username, normalized_username, avatar_url, daily_goal, exam_date, must_change_password, login_count, total_site_seconds, total_practice_seconds, last_login_at, last_active_at, created_at"
      )
      .eq("id", user.id)
      .maybeSingle(),
    admin.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
  ]);

  if (!profile) return null;
  const role: "user" | "admin" = roleRow?.role === "admin" ? "admin" : "user";

  const ctx: AuthSessionContext = {
    userId: user.id,
    profile: { ...(profile as ProfileRecord), role },
    role,
  };

  if (cacheKey) {
    const now = Date.now();
    const maxAllowedExp = expMs ? Math.min(now + AUTH_CACHE_TTL_MS, expMs - 5_000) : now + AUTH_CACHE_TTL_MS;
    if (maxAllowedExp > now + 1000) {
      if (authCache.size >= AUTH_CACHE_MAX_SIZE) {
        const oldestKey = authCache.keys().next().value;
        if (oldestKey) authCache.delete(oldestKey);
      }
      authCache.set(cacheKey, { ctx, expiresAt: maxAllowedExp });
    }
  }

  return ctx;
}

/**
 * Verify current user session on the server and load profile + role.
 * - Uses React per-request `cache()` to deduplicate within the same RSC render.
 * - Uses a 60s server-side cache keyed by SHA-256(exact verified access_token),
 *   strictly bounded by JWT expiry and immediately invalidated on logout/settings/password updates.
 */
export const getCurrentUserContext = cache(
  async (options: { bypassCache?: boolean } = {}): Promise<AuthSessionContext | null> => {
    const cookieStore = await cookies();
    const allCookies = cookieStore.getAll();
    const extracted = extractAccessTokenFromCookies(allCookies);

    // Fast path: no Supabase auth cookie at all -> definitely unauthenticated (0ms!)
    if (!extracted) {
      const hasAnySbCookie = allCookies.some(
        (c) => c.name.startsWith("sb-") && c.name.includes("auth-token")
      );
      if (!hasAnySbCookie) return null;
      return resolveUserContextUncached(null, null);
    }

    const tokenHash = crypto.createHash("sha256").update(extracted.token, "utf8").digest("hex");
    const now = Date.now();

    if (!options.bypassCache) {
      const hit = authCache.get(tokenHash);
      if (hit && hit.expiresAt > now) {
        return hit.ctx;
      }
    }

    // Deduplicate concurrent requests carrying the same token (e.g. parallel API fetches on page load)
    const inflight = authInflight.get(tokenHash);
    if (inflight) {
      return inflight;
    }

    const promise = resolveUserContextUncached(tokenHash, extracted.expMs).finally(() => {
      authInflight.delete(tokenHash);
    });
    authInflight.set(tokenHash, promise);
    return promise;
  }
);

export async function requireAuthenticatedUser(): Promise<AuthSessionContext> {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    throw new AuthError("请先登录账户", 401);
  }
  return ctx;
}

export async function requireAdminUser(): Promise<AuthSessionContext> {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    throw new AuthError("请先登录账户", 401);
  }
  if (ctx.role !== "admin") {
    throw new AuthError("无权访问管理员后台", 403);
  }
  return ctx;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}
