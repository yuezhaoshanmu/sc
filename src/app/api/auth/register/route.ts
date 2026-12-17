import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  usernameToInternalEmail,
  validatePassword,
  validateUsername,
} from "@/lib/supabase/auth-helpers";
import { generateRecoveryCode, hashRecoveryCode } from "@/lib/recovery";
import { extractTrustedClientIp } from "@/lib/tracking/ip";
import { parseUserAgent } from "@/lib/tracking/ua";
import { checkRateLimit } from "@/lib/tracking/rate-limit";

const registerSchema = z.object({
  username: z.string(),
  password: z.string(),
  confirmPassword: z.string(),
});

export async function POST(request: Request) {
  try {
    const ip = extractTrustedClientIp(request.headers);
    const rateKey = `register:${ip || "unknown"}`;
    const rl = checkRateLimit(rateKey, 10, 600);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `注册请求过于频繁，请 ${rl.retryAfterSeconds} 秒后再试` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "请完整填写用户名、密码和确认密码" }, { status: 400 });
    }

    const { username, password, confirmPassword } = parsed.data;

    const uCheck = validateUsername(username);
    if (!uCheck.valid) {
      return NextResponse.json({ error: uCheck.error }, { status: 400 });
    }

    const pCheck = validatePassword(password);
    if (!pCheck.valid) {
      return NextResponse.json({ error: pCheck.error }, { status: 400 });
    }

    if (password !== confirmPassword) {
      return NextResponse.json({ error: "两次输入的密码不一致" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();

    // Check case-insensitive username uniqueness
    const { data: existing } = await admin
      .from("profiles")
      .select("id")
      .eq("normalized_username", uCheck.normalized)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({ error: "该用户名已被注册，请换一个用户名" }, { status: 409 });
    }

    const internalEmail = usernameToInternalEmail(uCheck.normalized);

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
      user_metadata: {
        username: uCheck.cleaned,
      },
    });

    if (createErr || !created?.user) {
      const isDup = createErr?.message?.toLowerCase().includes("already");
      return NextResponse.json(
        { error: isDup ? "该用户名已被注册" : "注册失败，请稍后重试" },
        { status: isDup ? 409 : 500 }
      );
    }

    const userId = created.user.id;
    const nowIso = new Date().toISOString();

    const { error: profileErr } = await admin.from("profiles").insert({
      id: userId,
      username: uCheck.cleaned,
      normalized_username: uCheck.normalized,
      daily_goal: 50,
      login_count: 1,
      last_login_at: nowIso,
      last_active_at: nowIso,
    });

    if (profileErr) {
      await admin.auth.admin.deleteUser(userId);
      return NextResponse.json({ error: "创建用户资料失败，请重试" }, { status: 500 });
    }

    // Parallelize roles, settings, recovery code, and login log inserts (eliminates 3 serial round-trips!)
    const recoveryCode = generateRecoveryCode();
    const { hash, salt, hint } = hashRecoveryCode(recoveryCode);
    const ua = parseUserAgent(request.headers.get("user-agent"));
    const retentionDays = Math.max(1, Number(process.env.IP_LOG_RETENTION_DAYS || 30));
    const expiresAt = new Date(Date.now() + retentionDays * 86400_000).toISOString();

    const supabase = await createServerSupabaseClient();
    const [, , , , signInRes] = await Promise.all([
      admin.from("user_roles").insert({ user_id: userId, role: "user" }),
      admin.from("user_settings").insert({ user_id: userId }),
      admin.from("account_recovery").insert({
        user_id: userId,
        code_hash: hash,
        code_salt: salt,
        code_hint: hint,
      }),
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
      supabase.auth.signInWithPassword({
        email: internalEmail,
        password,
      }),
    ]);

    if (signInRes.error) {
      return NextResponse.json(
        { error: "账户已创建，但自动登录失败，请使用用户名密码登录" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      user: {
        id: userId,
        username: uCheck.cleaned,
        role: "user",
      },
      recoveryCode,
    });
  } catch (err) {
    console.error("Register error:", err);
    return NextResponse.json({ error: "注册服务暂时不可用，请检查服务端配置" }, { status: 500 });
  }
}
