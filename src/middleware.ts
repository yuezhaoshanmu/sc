import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/practice",
  "/wordbank",
  "/wrong-words",
  "/unfamiliar",
  "/review",
  "/favorites",
  "/profile",
  "/history",
  "/analytics",
  "/settings",
  "/admin",
];

/**
 * Inspect Supabase SSR auth cookies locally without making an unnecessary remote round-trip.
 * Returns { hasCookie, expMs } so middleware only calls remote `auth.getUser()` when:
 * - Landing on `/` or `/auth` with a cookie (instant redirect to `/dashboard`)
 * - Accessing `/admin` (strict server-side role gate)
 * - Token is within 5 minutes of expiry (proactive silent cookie refresh)
 * All protected layouts and API routes STILL perform authoritative server-side verification!
 */
function inspectAuthCookie(request: NextRequest): { hasCookie: boolean; nearExpiry: boolean } {
  const authCookies = request.cookies
    .getAll()
    .filter((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));

  if (authCookies.length === 0) {
    return { hasCookie: false, nearExpiry: false };
  }

  try {
    const base = authCookies.find((c) => c.name.endsWith("-auth-token"));
    let raw = base
      ? base.value
      : authCookies
          .filter((c) => /\.\d+$/.test(c.name))
          .sort((a, b) => Number(a.name.split(".").pop()) - Number(b.name.split(".").pop()))
          .map((c) => c.value)
          .join("");

    if (!raw) return { hasCookie: true, nearExpiry: true };

    if (raw.startsWith("base64-")) {
      raw = atob(raw.slice(7));
    } else if (raw.startsWith("%")) {
      raw = decodeURIComponent(raw);
    }

    const parsed = JSON.parse(raw) as { access_token?: string; expires_at?: number };
    const expSec = typeof parsed.expires_at === "number" ? parsed.expires_at : null;
    if (!parsed.access_token || !expSec) {
      return { hasCookie: true, nearExpiry: true };
    }

    const remainingMs = expSec * 1000 - Date.now();
    return { hasCookie: true, nearExpiry: remainingMs < 5 * 60_000 };
  } catch {
    return { hasCookie: true, nearExpiry: true };
  }
}

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key || url.includes("your-project-ref")) {
    return NextResponse.next();
  }

  const pathname = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const isAuthEntry = pathname === "/" || pathname === "/auth";
  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");

  const { hasCookie, nearExpiry } = inspectAuthCookie(request);

  // Fast path 1: No auth cookie at all -> 0ms decision, ZERO remote network round-trip!
  if (!hasCookie) {
    if (isProtected) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/";
      redirectUrl.search = "";
      redirectUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(redirectUrl);
    }
    return NextResponse.next();
  }

  // Fast path 2: Normal protected page navigation with fresh non-expired token ->
  // skip redundant middleware Tokyo round-trip; (app)/layout.tsx enforces authoritative auth!
  if (isProtected && !isAdminPath && !nearExpiry) {
    return NextResponse.next();
  }

  // Authoritative check needed (root `/` redirect, `/auth` redirect, `/admin` gate, or near-expiry token refresh)
  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isProtected && !user) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/";
    redirectUrl.search = "";
    redirectUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(redirectUrl);
  }

  if (isAdminPath && user) {
    const { data: roleRow } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();

    if (roleRow?.role !== "admin") {
      const dashUrl = request.nextUrl.clone();
      dashUrl.pathname = "/dashboard";
      dashUrl.search = "";
      return NextResponse.redirect(dashUrl);
    }
  }

  // Logged-in user visiting `/` or `/auth` -> direct server redirect to `/dashboard` (zero flash!)
  if (isAuthEntry && user) {
    const target = request.nextUrl.searchParams.get("redirect");
    const safeTarget =
      target && target.startsWith("/") && !target.startsWith("//") && target !== "/" && target !== "/auth"
        ? target
        : "/dashboard";
    const targetUrl = request.nextUrl.clone();
    targetUrl.pathname = safeTarget;
    targetUrl.search = "";
    return NextResponse.redirect(targetUrl);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Exclude /api/* (every API route enforces authoritative requireAuthenticatedUser/requireAdminUser),
     * static assets, and image files to eliminate duplicate remote auth round-trips.
     */
    "/((?!api/|_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
