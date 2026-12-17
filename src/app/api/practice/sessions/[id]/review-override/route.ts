import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";

const schema = z.object({
  itemId: z.string().uuid(),
  note: z.string().max(200).optional().default("用户申请人工复核：认为所填释义/表达合理"),
});

/**
 * Records manual review approval ("我的答案也正确") strictly SEPARATELY from the
 * immutable first machine verdict (`result`), avoiding silent distortion of machine stats.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { id: sessionId } = await context.params;
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "参数不合法" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from("practice_items")
      .update({
        manual_review_approved: true,
        manual_review_note: parsed.data.note,
        manual_reviewed_at: new Date().toISOString(),
      })
      .eq("id", parsed.data.itemId)
      .eq("session_id", sessionId)
      .eq("user_id", ctx.userId)
      .select("id, result, manual_review_approved, manual_reviewed_at")
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: "记录复核失败" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      item: data,
      message: "已记录人工复核标记（首次机判记录已完整保留以供对照）",
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "复核提交失败" }, { status: 500 });
  }
}
