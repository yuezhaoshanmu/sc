import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchUserWordStatsMap, getCorpusBundle } from "@/lib/supabase/queries";
import { getBeijingDateKey } from "@/lib/time";

export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();

    const [bundle, statsMap, { data: dailyRows }, { data: sessions }] = await Promise.all([
      getCorpusBundle(),
      fetchUserWordStatsMap(ctx.userId),
      admin
        .from("daily_stats")
        .select("stat_date, attempts_count, practice_active_seconds")
        .eq("user_id", ctx.userId)
        .order("stat_date", { ascending: false }),
      admin
        .from("practice_sessions")
        .select("id, status")
        .eq("user_id", ctx.userId),
    ]);

    const wordMap = bundle.byId;
    const allWords = bundle.words;

    const activeDaysSet = new Set(
      (dailyRows || [])
        .filter((d) => (d.attempts_count || 0) > 0 || (d.practice_active_seconds || 0) > 0)
        .map((d) => d.stat_date)
    );

    const todayKey = getBeijingDateKey();
    const baseMs = Date.parse(`${todayKey}T12:00:00+08:00`);
    let streakDays = 0;
    let offset = activeDaysSet.has(todayKey) ? 0 : 1;
    while (offset < 3650) {
      const k = getBeijingDateKey(new Date(baseMs - offset * 86400_000));
      if (activeDaysSet.has(k)) {
        streakDays++;
        offset++;
      } else {
        break;
      }
    }

    let totalAttempts = 0;
    let totalCorrect = 0;
    let totalWrong = 0;
    let totalUnfamiliar = 0;
    let totalHinted = 0;
    let studiedWords = 0;
    let masteredWords = 0;

    const wrongLeaderboard: Array<{
      rank: number;
      word_id: number;
      word: string;
      meanings: string;
      phonetic: string;
      chinese_pronunciation: string;
      total_frequency: number;
      original_level: string;
      total_attempts: number;
      wrong_count: number;
      unfamiliar_count: number;
      correct_count: number;
      hinted_count: number;
      independent_accuracy: number;
      consecutive_correct: number;
      last_wrong_at: string | null;
      next_review_at: string | null;
      mastery_level: string;
    }> = [];

    for (const st of statsMap.values()) {
      totalAttempts += st.total_attempts;
      totalCorrect += st.correct_count;
      totalWrong += st.wrong_count;
      totalUnfamiliar += st.unfamiliar_count;
      totalHinted += st.hinted_count;

      if (st.mastery_level !== "unlearned") studiedWords++;
      if (st.mastery_level === "mastered") masteredWords++;

      if (st.wrong_count > 0 || st.unfamiliar_count > 0) {
        const w = wordMap.get(st.word_id);
        if (w) {
          wrongLeaderboard.push({
            rank: 0,
            word_id: st.word_id,
            word: w.word,
            meanings: w.meanings,
            phonetic: w.phonetic,
            chinese_pronunciation: w.chinese_pronunciation,
            total_frequency: w.total_frequency,
            original_level: w.original_level,
            total_attempts: st.total_attempts,
            wrong_count: st.wrong_count,
            unfamiliar_count: st.unfamiliar_count,
            correct_count: st.correct_count,
            hinted_count: st.hinted_count,
            independent_accuracy:
              st.total_attempts > 0
                ? Math.round((st.correct_count / st.total_attempts) * 1000) / 10
                : 0,
            consecutive_correct: st.consecutive_correct,
            last_wrong_at: st.last_wrong_at,
            next_review_at: st.next_review_at,
            mastery_level: st.mastery_level,
          });
        }
      }
    }

    wrongLeaderboard.sort(
      (a, b) =>
        b.wrong_count - a.wrong_count ||
        b.unfamiliar_count - a.unfamiliar_count ||
        b.total_frequency - a.total_frequency
    );
    wrongLeaderboard.forEach((item, idx) => {
      item.rank = idx + 1;
    });

    const historicalAccuracy =
      totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 1000) / 10 : 0;

    return NextResponse.json({
      profile: ctx.profile,
      summary: {
        registeredAt: ctx.profile.created_at,
        totalStudyDays: activeDaysSet.size,
        streakDays,
        totalSessions: (sessions || []).length,
        completedSessions: (sessions || []).filter((s) => s.status === "completed").length,
        totalPracticeSeconds: ctx.profile.total_practice_seconds || 0,
        totalSiteSeconds: ctx.profile.total_site_seconds || 0,
        totalAttempts,
        totalCorrect,
        totalWrong,
        totalUnfamiliar,
        totalHinted,
        historicalAccuracy,
        studiedWords,
        masteredWords,
        unmasteredStudiedWords: Math.max(0, studiedWords - masteredWords),
        remainingUnlearnedWords: Math.max(0, allWords.length - studiedWords),
        totalCorpusWords: allWords.length,
      },
      wrongLeaderboard,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Profile GET error:", err);
    return NextResponse.json({ error: "加载个人中心失败" }, { status: 500 });
  }
}
