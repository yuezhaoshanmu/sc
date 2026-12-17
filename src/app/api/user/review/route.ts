import { NextResponse } from "next/server";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchUserWordStatsMap, getCorpusBundle } from "@/lib/supabase/queries";
import { computeSmartPriorityScore } from "@/lib/practice/srs";
import type { UserWordStat, WordRecord } from "@/lib/types";

function toLeanReviewItem(
  w: WordRecord,
  st: UserWordStat | null,
  priorityScore?: number
) {
  return {
    id: w.id,
    word: w.word,
    phonetic: w.phonetic,
    chinese_pronunciation: w.chinese_pronunciation,
    meanings: w.meanings,
    total_frequency: w.total_frequency,
    year_count: w.year_count,
    original_level: w.original_level,
    original_group: w.original_group,
    user_stat: st
      ? {
          mastery_level: st.mastery_level,
          review_stage: st.review_stage,
          wrong_count: st.wrong_count,
          unfamiliar_count: st.unfamiliar_count,
          next_review_at: st.next_review_at,
          is_unfamiliar: st.is_unfamiliar,
          in_wrong_book: st.in_wrong_book,
        }
      : null,
    ...(priorityScore !== undefined ? { priority_score: priorityScore } : {}),
  };
}

export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const now = new Date();
    const nowMs = now.getTime();

    // Only corpus (in-memory) + user_word_stats (NO favorites query needed!)
    const [bundle, statsMap] = await Promise.all([
      getCorpusBundle(),
      fetchUserWordStatsMap(ctx.userId),
    ]);

    const dueItems: Array<ReturnType<typeof toLeanReviewItem> & { priority_score: number }> = [];
    const upcomingItems: Array<{ item: ReturnType<typeof toLeanReviewItem>; nextMs: number }> = [];

    for (const [wordId, st] of statsMap.entries()) {
      if (!st.next_review_at) continue;
      const w = bundle.byId.get(wordId);
      if (!w) continue;
      const nextMs = Date.parse(st.next_review_at);
      if (nextMs <= nowMs) {
        const score = computeSmartPriorityScore(w, st, ctx.profile.exam_date, now);
        dueItems.push(toLeanReviewItem(w, st, score) as ReturnType<typeof toLeanReviewItem> & { priority_score: number });
      } else {
        upcomingItems.push({ item: toLeanReviewItem(w, st), nextMs });
      }
    }

    dueItems.sort((a, b) => b.priority_score - a.priority_score);
    upcomingItems.sort((a, b) => a.nextMs - b.nextMs);

    // Top 25 smart recommendations from unmastered corpus
    const smartCandidates: Array<{ w: WordRecord; st: UserWordStat | null; score: number }> = [];
    for (const w of bundle.words) {
      const st = statsMap.get(w.id) ?? null;
      if (st && st.mastery_level === "mastered") continue;
      const score = computeSmartPriorityScore(w, st, ctx.profile.exam_date, now);
      smartCandidates.push({ w, st, score });
    }
    smartCandidates.sort((a, b) => b.score - a.score);
    const smartRecommended = smartCandidates
      .slice(0, 25)
      .map((c) => toLeanReviewItem(c.w, c.st, c.score));

    return NextResponse.json(
      {
        dueCount: dueItems.length,
        dueItems: dueItems.slice(0, 100),
        upcomingItems: upcomingItems.slice(0, 30).map((u) => u.item),
        smartRecommended,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Review GET error:", err);
    return NextResponse.json({ error: "加载今日复习列表失败" }, { status: 500 });
  }
}
