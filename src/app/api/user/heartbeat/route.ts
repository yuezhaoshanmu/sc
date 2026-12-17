import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { parseUserAgent } from "@/lib/tracking/ua";

const heartbeatSchema = z.object({
  clientSessionId: z.string().min(4).max(120),
  deltaSeconds: z.number().int().min(0).max(60),
  isPracticing: z.boolean().default(false),
  practiceSessionId: z.string().uuid().nullable().optional(),
});

/**
 * Receives 30s active heartbeats (and sendBeacon page-unload flushes).
 * Uses PostgreSQL `record_activity_heartbeat` with 30-second deduplication buckets
 * so multiple tabs or simultaneous devices NEVER double-count overlapping time.
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const text = await request.text();
    const body = text ? JSON.parse(text) : {};
    const parsed = heartbeatSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "无效心跳参数" }, { status: 400 });
    }

    const ua = parseUserAgent(request.headers.get("user-agent"));
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin.rpc("record_activity_heartbeat", {
      p_user_id: ctx.userId,
      p_client_session_id: parsed.data.clientSessionId,
      p_delta_seconds: Math.min(30, parsed.data.deltaSeconds),
      p_is_practicing: parsed.data.isPracticing,
      p_practice_session_id: parsed.data.practiceSessionId ?? null,
      p_device_type: ua.deviceType,
    });

    if (error) {
      console.error("Heartbeat RPC error:", error);
      return NextResponse.json({ error: "记录活跃状态失败" }, { status: 500 });
    }

    return NextResponse.json({ ok: true, ...(data as Record<string, unknown>) });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "心跳上报失败" }, { status: 500 });
  }
}
