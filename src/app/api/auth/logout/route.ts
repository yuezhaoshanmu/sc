import { NextResponse } from "next/server";
import { getCurrentUserContext, invalidateUserAuthCache } from "@/lib/supabase/auth-helpers";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST() {
  try {
    const ctx = await getCurrentUserContext().catch(() => null);
    if (ctx) {
      invalidateUserAuthCache(ctx.userId);
    }
    const supabase = await createServerSupabaseClient();
    await supabase.auth.signOut();
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Logout error:", err);
    return NextResponse.json({ error: "退出登录失败" }, { status: 500 });
  }
}
