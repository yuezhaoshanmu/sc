import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAdminUser } from "@/lib/supabase/auth-helpers";

async function runCleanup() {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.rpc("cleanup_expired_login_ips");
  if (error) {
    throw new Error(error.message);
  }
  return Number(data || 0);
}

/**
 * Supports both Vercel Cron (Bearer CRON_SECRET) and manual Admin trigger.
 */
export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
      const deleted = await runCleanup();
      return NextResponse.json({ ok: true, deletedExpiredLoginLogs: deleted });
    }

    await requireAdminUser();
    const deleted = await runCleanup();
    return NextResponse.json({ ok: true, deletedExpiredLoginLogs: deleted });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "清理过期 IP 日志失败" }, { status: 500 });
  }
}

export async function POST() {
  try {
    const adminCtx = await requireAdminUser();
    const deleted = await runCleanup();
    const admin = createAdminSupabaseClient();
    await admin.from("admin_audit_logs").insert({
      admin_user_id: adminCtx.userId,
      action: "cleanup_expired_login_ips",
      metadata: { deleted_count: deleted },
    });
    return NextResponse.json({ ok: true, deletedExpiredLoginLogs: deleted });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "清理过期 IP 日志失败" }, { status: 500 });
  }
}
