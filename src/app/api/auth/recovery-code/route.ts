import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { generateRecoveryCode, hashRecoveryCode } from "@/lib/recovery";

export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();

    const { data } = await admin
      .from("account_recovery")
      .select("code_hint, created_at")
      .eq("user_id", ctx.userId)
      .is("used_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return NextResponse.json({
      hasActiveCode: Boolean(data),
      codeHint: data?.code_hint ?? null,
      createdAt: data?.created_at ?? null,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "获取恢复码状态失败" }, { status: 500 });
  }
}

export async function POST() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();

    // Revoke all previously unused codes
    await admin
      .from("account_recovery")
      .update({ revoked_at: nowIso })
      .eq("user_id", ctx.userId)
      .is("used_at", null)
      .is("revoked_at", null);

    const newCode = generateRecoveryCode();
    const { hash, salt, hint } = hashRecoveryCode(newCode);

    await admin.from("account_recovery").insert({
      user_id: ctx.userId,
      code_hash: hash,
      code_salt: salt,
      code_hint: hint,
    });

    return NextResponse.json({
      success: true,
      recoveryCode: newCode,
      codeHint: hint,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "重新生成恢复码失败" }, { status: 500 });
  }
}
