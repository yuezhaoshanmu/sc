import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { normalizeUsername, usernameToInternalEmail } from "@/lib/supabase/auth-helpers";
import { extractTrustedClientIp } from "@/lib/tracking/ip";
import { parseUserAgent } from "@/lib/tracking/ua";
import { checkRateLimit, resetRateLimit } from "@/lib/tracking/rate-limit";

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export async function POST(request: Request) {
  try {
    const ip = extractTrustedClientIp(request.headers);
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "请输入用户名和密码" }, { status: 400 });
    }

    const normalized = normalizeUsername(parsed.data.username);
    const rateKey = `login:${ip || "unknown"}:${normalized}`;
    const rl = checkRateLimit(rateKey, 8, 300);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `登录尝试次数过多，请 ${rl.retryAfterSeconds} 秒后再试` },
        { status: 429 }
      );
    }

    const internalEmail = usernameToInternalEmail(normalized);
    const supabase = await createServerSupabaseClient();

    const { data: authData, error: signInErr } = await supabase.auth.signInWithPassword({
      email: internalEmail,
      password: parsed.data.password,
    });

    if (signInErr || !authData.user) {
      return NextResponse.json({ error: "用户名或密码错误" }, { status: 401 });
    }

    resetRateLimit(rateKey);

    const userId = authData.user.id;
    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();

    const ua = parseUserAgent(request.headers.get("user-agent"));
    const retentionDays = Math.max(1, Number(process.env.IP_LOG_RETENTION_DAYS || 30));
    const expiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();

    const [{ data: profile }, { data: roleRow }] = await Promise.all([
      admin
        .from("profiles")
        .select("id, username, must_change_password, login_count")
        .eq("id", userId)
        .maybeSingle(),
      admin.from("user_roles").select("role").eq("user_id", userId).maybeSingle(),
      admin.from("login_logs").insert({
        user_id: userId,
        ip_address: ip,
        device_type: ua.deviceType,
        os_name: ua.osName,
        browser_name: ua.browserName,
        browser_version: ua.browserVersion,
        user_agent_raw: request.headers.get("user-agent")?.slice(0, 500) || null,
        logged_in_at: nowIso,
        expires_at: expiresAt,
      }),
    ]);

    await admin
      .from("profiles")
      .update({
        last_login_at: nowIso,
        last_active_at: nowIso,
        login_count: (profile?.login_count ?? 0) + 1,
      })
      .eq("id", userId);

    return NextResponse.json({
      success: true,
      user: {
        id: userId,
        username: profile?.username || parsed.data.username.trim(),
        role: roleRow?.role === "admin" ? "admin" : "user",
        mustChangePassword: Boolean(profile?.must_change_password),
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json({ error: "登录服务暂时不可用，请检查服务端配置" }, { status: 500 });
  }
}
