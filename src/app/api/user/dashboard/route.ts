import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { getCorpusBundle } from "@/lib/supabase/queries";
import { getBeijingDateKey, getDaysUntilExam, getLastNDaysBeijing } from "@/lib/time";
import { ENCOURAGEMENT_QUOTES } from "@/lib/constants";

function calculateStreak(studyDatesSet: Set<string>, todayKey: string): number {
  let streak = 0;
  const baseMs = Date.parse(`${todayKey}T12:00:00+08:00`);
  let offset = studyDatesSet.has(todayKey) ? 0 : 1;
  while (offset < 3650) {
    const key = getBeijingDateKey(new Date(baseMs - offset * 86400_000));
    if (studyDatesSet.has(key)) {
      streak++;
      offset++;
    } else {
      break;
    }
  }
  return streak;
}

export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();
    const todayKey = getBeijingDateKey();
    const nowMs = Date.now();
    const oldestHeatmapDate = getLastNDaysBeijing(140)[0];

    const [bundle, { data: statRows }, { data: dailyRows }, { data: activeSessions }] =
      await Promise.all([
        getCorpusBundle(),
        admin
          .from("user_word_stats")
          .select("word_id, mastery_level, next_review_at, in_wrong_book, wrong_count, is_unfamiliar")
          .eq("user_id", ctx.userId)
          .limit(3000),
        admin
          .from("daily_stats")
          .select(
            "stat_date, studied_words_count, attempts_count, correct_count, wrong_count, unfamiliar_count, practice_active_seconds, site_active_seconds"
          )
          .eq("user_id", ctx.userId)
          .gte("stat_date", oldestHeatmapDate)
          .order("stat_date", { ascending: true }),
        admin
          .from("practice_sessions")
          .select("id, title, mode, planned_count, completed_count, accuracy, status, started_at")
          .eq("user_id", ctx.userId)
          .in("status", ["in_progress", "paused"])
          .order("updated_at", { ascending: false })
          .limit(1),
      ]);

    const dailyMap = new Map((dailyRows || []).map((r) => [r.stat_date, r]));
    const todayStats = dailyMap.get(todayKey);

    const activeStudyDates = new Set(
      (dailyRows || [])
        .filter((r) => (r.attempts_count || 0) > 0 || (r.practice_active_seconds || 0) > 0)
        .map((r) => r.stat_date)
    );
    const streakDays = calculateStreak(activeStudyDates, todayKey);

    const levels = {
      A: { total: bundle.levelTotals.A, studied: 0, mastered: 0 },
      B: { total: bundle.levelTotals.B, studied: 0, mastered: 0 },
      C: { total: bundle.levelTotals.C, studied: 0, mastered: 0 },
      G: { total: bundle.levelTotals.G, studied: 0, mastered: 0 },
    };
    const highFreqTotal = bundle.highFreqTotal;
    let highFreqMastered = 0;
    let totalMastered = 0;
    let totalStudied = 0;
    let dueReviewCount = 0;
    let wrongBookCount = 0;
    let unfamiliarCount = 0;

    // Iterate ONLY over user's studied rows (O(studied) instead of O(3000)!)
    for (const st of statRows || []) {
      const w = bundle.byId.get(st.word_id);
      if (!w) continue;

      if (st.mastery_level !== "unlearned") {
        totalStudied++;
        levels[w.original_level].studied++;
        if (st.mastery_level === "mastered") {
          totalMastered++;
          levels[w.original_level].mastered++;
          if (w.total_frequency >= 5) highFreqMastered++;
        }
        if (st.next_review_at && Date.parse(st.next_review_at) <= nowMs) {
          dueReviewCount++;
        }
        if (st.in_wrong_book || st.wrong_count > 0) {
          wrongBookCount++;
        }
        if (st.is_unfamiliar) {
          unfamiliarCount++;
        }
      }
    }

    const last30Keys = getLastNDaysBeijing(30);
    const trend30 = last30Keys.map((date) => {
      const r = dailyMap.get(date);
      const attempts = r?.attempts_count ?? 0;
      const correct = r?.correct_count ?? 0;
      return {
        date,
        label: date.slice(5),
        studiedWords: r?.studied_words_count ?? 0,
        attempts,
        correct,
        wrong: r?.wrong_count ?? 0,
        unfamiliar: r?.unfamiliar_count ?? 0,
        accuracy: attempts > 0 ? Math.round((correct / attempts) * 1000) / 10 : 0,
        practiceMinutes: Math.round(((r?.practice_active_seconds ?? 0) / 60) * 10) / 10,
      };
    });

    const heatmapKeys = getLastNDaysBeijing(140);
    const heatmap = heatmapKeys.map((date) => {
      const r = dailyMap.get(date);
      const count = r?.studied_words_count ?? 0;
      const attempts = r?.attempts_count ?? 0;
      let level = 0;
      if (attempts > 0) {
        if (count >= 50 || attempts >= 80) level = 4;
        else if (count >= 30 || attempts >= 50) level = 3;
        else if (count >= 15 || attempts >= 20) level = 2;
        else level = 1;
      }
      return {
        date,
        count,
        attempts,
        practiceSeconds: r?.practice_active_seconds ?? 0,
        level,
      };
    });

    const todayAttempts = todayStats?.attempts_count ?? 0;
    const todayCorrect = todayStats?.correct_count ?? 0;
    const todayAccuracy =
      todayAttempts > 0 ? Math.round((todayCorrect / todayAttempts) * 1000) / 10 : 0;

    const quoteIdx =
      (Number(todayKey.replace(/-/g, "")) + ctx.profile.username.length) %
      ENCOURAGEMENT_QUOTES.length;

    const totalWords = bundle.words.length;

    return NextResponse.json(
      {
        profile: ctx.profile,
        todayKey,
        daysUntilExam: getDaysUntilExam(ctx.profile.exam_date),
        streakDays,
        encouragement: ENCOURAGEMENT_QUOTES[quoteIdx],
        today: {
          studiedWords: todayStats?.studied_words_count ?? 0,
          dailyGoal: ctx.profile.daily_goal,
          attempts: todayAttempts,
          correct: todayCorrect,
          accuracy: todayAccuracy,
          practiceSeconds: todayStats?.practice_active_seconds ?? 0,
          siteSeconds: todayStats?.site_active_seconds ?? 0,
          newWrong: todayStats?.wrong_count ?? 0,
          dueReviewCount,
        },
        overall: {
          totalWords,
          studiedCount: totalStudied,
          masteredCount: totalMastered,
          masteryRate: totalWords > 0 ? Math.round((totalMastered / totalWords) * 1000) / 10 : 0,
          wrongBookCount,
          unfamiliarCount,
          levels,
          highFreq: {
            total: highFreqTotal,
            mastered: highFreqMastered,
          },
        },
        resumableSession: activeSessions?.[0] ?? null,
        trend30,
        trend7: trend30.slice(-7),
        heatmap,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Dashboard GET error:", err);
    return NextResponse.json({ error: "加载首页数据失败" }, { status: 500 });
  }
}
