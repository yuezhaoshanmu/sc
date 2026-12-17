import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  AuthError,
  invalidateUserAuthCache,
  requireAuthenticatedUser,
  usernameToInternalEmail,
  validatePassword,
} from "@/lib/supabase/auth-helpers";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
  confirmPassword: z.string().min(8),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "请填写完整的当前密码和新密码" }, { status: 400 });
    }

    const { currentPassword, newPassword, confirmPassword } = parsed.data;
    if (newPassword !== confirmPassword) {
      return NextResponse.json({ error: "两次输入的新密码不一致" }, { status: 400 });
    }
    const pCheck = validatePassword(newPassword);
    if (!pCheck.valid) {
      return NextResponse.json({ error: pCheck.error }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const internalEmail = usernameToInternalEmail(ctx.profile.normalized_username);

    // Verify current password before changing
    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: internalEmail,
      password: currentPassword,
    });
    if (verifyErr) {
      return NextResponse.json({ error: "当前密码不正确" }, { status: 400 });
    }

    const { error: updateErr } = await supabase.auth.updateUser({
      password: newPassword,
    });
    if (updateErr) {
      return NextResponse.json({ error: "修改密码失败，请重试" }, { status: 500 });
    }

    const admin = createAdminSupabaseClient();
    await admin
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", ctx.userId);

    invalidateUserAuthCache(ctx.userId);

    return NextResponse.json({ success: true, message: "密码修改成功" });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "修改密码服务异常" }, { status: 500 });
  }
}
