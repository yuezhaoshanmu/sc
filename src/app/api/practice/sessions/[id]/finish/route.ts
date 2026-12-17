import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { getBeijingDateKey } from "@/lib/time";

const finishSchema = z.object({
  status: z.enum(["completed", "paused", "in_progress"]),
  activeDurationDeltaSeconds: z.number().int().min(0).max(300).optional().default(0),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { id: sessionId } = await context.params;
    const body = await request.json();
    const parsed = finishSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "无效的状态更新请求" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { data: session } = await admin
      .from("practice_sessions")
      .select("*")
      .eq("id", sessionId)
      .eq("user_id", ctx.userId)
      .maybeSingle();

    if (!session) {
      return NextResponse.json({ error: "未找到该练习会话" }, { status: 404 });
    }

    const wasAlreadyCompleted = session.status === "completed";
    const nowIso = new Date().toISOString();
    const nextDuration =
      (session.active_duration_seconds || 0) +
      Math.min(30, parsed.data.activeDurationDeltaSeconds || 0);

    const updatePayload: Record<string, unknown> = {
      status: parsed.data.status,
      active_duration_seconds: nextDuration,
    };
    if (parsed.data.status === "completed" && !session.finished_at) {
      updatePayload.finished_at = nowIso;
    }

    const { data: updated, error } = await admin
      .from("practice_sessions")
      .update(updatePayload)
      .eq("id", sessionId)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: "更新练习状态失败" }, { status: 500 });
    }

    // Increment daily completed sessions once when transitioning to completed
    if (parsed.data.status === "completed" && !wasAlreadyCompleted) {
      const bjDate = getBeijingDateKey();
      const { data: existingDaily } = await admin
        .from("daily_stats")
        .select("id, sessions_completed")
        .eq("user_id", ctx.userId)
        .eq("stat_date", bjDate)
        .maybeSingle();

      if (existingDaily) {
        await admin
          .from("daily_stats")
          .update({ sessions_completed: existingDaily.sessions_completed + 1 })
          .eq("id", existingDaily.id);
      } else {
        await admin.from("daily_stats").insert({
          user_id: ctx.userId,
          stat_date: bjDate,
          sessions_completed: 1,
        });
      }
    }

    return NextResponse.json({ session: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "保存练习状态失败" }, { status: 500 });
  }
}
