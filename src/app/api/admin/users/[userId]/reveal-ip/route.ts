import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAdminUser } from "@/lib/supabase/auth-helpers";
import { extractTrustedClientIp } from "@/lib/tracking/ip";

/**
 * Authorized admin action to reveal unmasked login IP history for a specific user.
 * Mandatory audit logging to `admin_audit_logs`.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const adminCtx = await requireAdminUser();
    const { userId } = await context.params;
    const adminIp = extractTrustedClientIp(request.headers);
    const admin = createAdminSupabaseClient();

    const { data: logs, error } = await admin
      .from("login_logs")
      .select("id, ip_address, logged_in_at, device_type, os_name, browser_name, browser_version")
      .eq("user_id", userId)
      .order("logged_in_at", { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: "读取完整 IP 记录失败" }, { status: 500 });
    }

    // Write mandatory audit log entry
    await admin.from("admin_audit_logs").insert({
      admin_user_id: adminCtx.userId,
      action: "reveal_user_ip_history",
      target_user_id: userId,
      metadata: {
        revealed_count: (logs || []).length,
        admin_username: adminCtx.profile.username,
      },
      ip_address: adminIp,
    });

    return NextResponse.json({
      success: true,
      auditRecorded: true,
      logs: (logs || []).map((l) => ({
        id: l.id,
        full_ip: l.ip_address || "未知",
        logged_in_at: l.logged_in_at,
        device_type: l.device_type,
        os_name: l.os_name,
        browser_name: l.browser_name,
        browser_version: l.browser_version,
      })),
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "查看完整 IP 失败" }, { status: 500 });
  }
}
