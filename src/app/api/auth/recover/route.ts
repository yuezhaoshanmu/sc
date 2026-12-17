import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { invalidateUserAuthCache, normalizeUsername, validatePassword } from "@/lib/supabase/auth-helpers";
import { generateRecoveryCode, hashRecoveryCode, verifyRecoveryCode } from "@/lib/recovery";
import { extractTrustedClientIp } from "@/lib/tracking/ip";
import { checkRateLimit } from "@/lib/tracking/rate-limit";

const recoverSchema = z.object({
  username: z.string().min(2),
  recoveryCode: z.string().min(8),
  newPassword: z.string().min(8),
  confirmPassword: z.string().min(8),
});

export async function POST(request: Request) {
  try {
    const ip = extractTrustedClientIp(request.headers);
    const rl = checkRateLimit(`recover:${ip || "unknown"}`, 6, 600);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `尝试次数过多，请 ${rl.retryAfterSeconds} 秒后再试` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = recoverSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "请填写完整的用户名、恢复码和新密码" }, { status: 400 });
    }

    const { username, recoveryCode, newPassword, confirmPassword } = parsed.data;
    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: "两次输入的新密码不一致" }, { status: 400 });
    }

    const pCheck = validatePassword(newPassword);
    if (!pCheck.valid) {
      return NextResponse.json({ error: pCheck.error }, { status: 400 });
    }

    const normalized = normalizeUsername(username);
    const admin = createAdminSupabaseClient();

    const { data: profile } = await admin
      .from("profiles")
      .select("id, username")
      .eq("normalized_username", normalized)
      .maybeSingle();

    if (!profile) {
      return NextResponse.json({ error: "用户名或恢复码无效" }, { status: 400 });
    }

    // Fetch active (unused & unrevoked) recovery codes
    const { data: codes } = await admin
      .from("account_recovery")
      .select("*")
      .eq("user_id", profile.id)
      .is("used_at", null)
      .is("revoked_at", null);

    const matched = (codes || []).find((row) =>
      verifyRecoveryCode(recoveryCode, row.code_hash, row.code_salt)
    );

    if (!matched) {
      return NextResponse.json({ error: "用户名或恢复码无效（恢复码仅可使用一次）" }, { status: 400 });
    }

    const nowIso = new Date().toISOString();

    // Immediately invalidate the used recovery code atomically (guard against race condition)
    const { data: invalidated } = await admin
      .from("account_recovery")
      .update({ used_at: nowIso })
      .eq("id", matched.id)
      .is("used_at", null)
      .select("id")
      .maybeSingle();

    if (!invalidated) {
      return NextResponse.json({ error: "该恢复码已被使用" }, { status: 400 });
    }

    // Reset password in Supabase Auth
    const { error: updateErr } = await admin.auth.admin.updateUserById(profile.id, {
      password: newPassword,
    });

    if (updateErr) {
      return NextResponse.json({ error: "重置密码失败，请稍后重试" }, { status: 500 });
    }

    await admin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", profile.id);

    invalidateUserAuthCache(profile.id);

    // Issue a brand new one-time recovery code for future emergencies
    const nextCode = generateRecoveryCode();
    const { hash, salt, hint } = hashRecoveryCode(nextCode);
    await admin.from("account_recovery").insert({
      user_id: profile.id,
      code_hash: hash,
      code_salt: salt,
      code_hint: hint,
    });

    return NextResponse.json({
      success: true,
      message: "密码已重置，原恢复码已立即失效。请妥善保存下方新的一次性恢复码。",
      newRecoveryCode: nextCode,
    });
  } catch (err) {
    console.error("Recover error:", err);
    return NextResponse.json({ error: "账户恢复服务暂时不可用" }, { status: 500 });
  }
}
