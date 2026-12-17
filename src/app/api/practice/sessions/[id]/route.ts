import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { findCorpusSynonymsFast, getCorpusBundle } from "@/lib/supabase/queries";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const includeStats = searchParams.get("includeStats") !== "0";
    const admin = createAdminSupabaseClient();

    // Run session, items, favorites, and in-memory corpus in ONE parallel round-trip (eliminates 3 serial awaits!)
    const [{ data: session, error: sessErr }, { data: items, error: itemsErr }, { data: favs }, bundle] =
      await Promise.all([
        admin
          .from("practice_sessions")
          .select("*")
          .eq("id", id)
          .eq("user_id", ctx.userId)
          .maybeSingle(),
        admin
          .from("practice_items")
          .select(
            "id, session_id, user_id, word_id, question_order, question_type, prompt_snapshot, user_answer, correct_answer_snapshot, result, error_type, used_hint, hint_types, is_unfamiliar, manual_review_approved, manual_review_note, manual_reviewed_at, retry_correct_count, response_time_ms, answered_at"
          )
          .eq("session_id", id)
          .eq("user_id", ctx.userId)
          .order("question_order", { ascending: true }),
        admin.from("favorites").select("word_id").eq("user_id", ctx.userId),
        getCorpusBundle(),
      ]);

    if (sessErr || !session) {
      return NextResponse.json({ error: "未找到该练习记录" }, { status: 404 });
    }
    if (itemsErr) {
      return NextResponse.json({ error: "加载练习题目失败" }, { status: 500 });
    }

    const itemList = items || [];
    const wordIds = itemList.map((it) => it.word_id);
    const favSet = new Set((favs || []).map((f) => f.word_id));

    let statMap = new Map<number, unknown>();
    if (includeStats && wordIds.length > 0) {
      const { data: stats } = await admin
        .from("user_word_stats")
        .select(
          "word_id, total_attempts, correct_count, wrong_count, unfamiliar_count, mastery_level, next_review_at, review_stage, is_unfamiliar, in_wrong_book"
        )
        .eq("user_id", ctx.userId)
        .in("word_id", wordIds);
      statMap = new Map((stats || []).map((s) => [s.word_id, s]));
    }

    const enrichedItems = itemList.map((it) => {
      const w = bundle.byId.get(it.word_id);
      return {
        ...it,
        word: w
          ? {
              id: w.id,
              word: w.word,
              phonetic: w.phonetic,
              chinese_pronunciation: w.chinese_pronunciation,
              meanings: w.meanings,
              accepted_answers: w.accepted_answers,
              spelling_variants: w.spelling_variants,
              part_of_speech: w.part_of_speech,
              frequency_2021: w.frequency_2021,
              frequency_2022: w.frequency_2022,
              frequency_2023: w.frequency_2023,
              frequency_2024: w.frequency_2024,
              frequency_2025: w.frequency_2025,
              total_frequency: w.total_frequency,
              year_count: w.year_count,
              original_level: w.original_level,
              original_group: w.original_group,
              phrases: w.phrases,
              example_sentence: w.example_sentence,
              example_translation: w.example_translation,
              usage_note: w.usage_note,
              audio_url: w.audio_url,
            }
          : null,
        synonyms: w ? findCorpusSynonymsFast(w, bundle) : [],
        user_stat: statMap.get(it.word_id) ?? null,
        is_favorite: favSet.has(it.word_id),
      };
    });

    return NextResponse.json({
      session,
      items: enrichedItems,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "加载练习会话失败" }, { status: 500 });
  }
}
