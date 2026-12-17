import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { id } = await context.params;
    const wordId = Number(id);
    if (!Number.isInteger(wordId) || wordId < 1) {
      return NextResponse.json({ error: "无效的单词 ID" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();

    const [{ data: word }, { data: stat }, { data: fav }, { data: history }] = await Promise.all([
      admin.from("words").select("*").eq("id", wordId).maybeSingle(),
      admin
        .from("user_word_stats")
        .select("*")
        .eq("user_id", ctx.userId)
        .eq("word_id", wordId)
        .maybeSingle(),
      admin
        .from("favorites")
        .select("created_at")
        .eq("user_id", ctx.userId)
        .eq("word_id", wordId)
        .maybeSingle(),
      admin
        .from("practice_items")
        .select(
          "id, session_id, question_type, user_answer, correct_answer_snapshot, result, error_type, used_hint, is_unfamiliar, manual_review_approved, response_time_ms, answered_at"
        )
        .eq("user_id", ctx.userId)
        .eq("word_id", wordId)
        .neq("result", "pending")
        .order("answered_at", { ascending: false })
        .limit(50),
    ]);

    if (!word) {
      return NextResponse.json({ error: "未找到该单词" }, { status: 404 });
    }

    return NextResponse.json({
      word,
      stat: stat ?? null,
      isFavorite: Boolean(fav),
      timeline: history ?? [],
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "加载单词详情失败" }, { status: 500 });
  }
}
