import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchAllWordsFromDb, fetchUserWordStatsMap } from "@/lib/supabase/queries";
import { getLastNDaysBeijing } from "@/lib/time";

export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();

    const [allWords, statsMap, { data: dailyRows }, { data: recentItems }] = await Promise.all([
      fetchAllWordsFromDb(),
      fetchUserWordStatsMap(ctx.userId),
      admin
        .from("daily_stats")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("stat_date", { ascending: true })
        .limit(90),
      admin
        .from("practice_items")
        .select("word_id, question_type, result, error_type")
        .eq("user_id", ctx.userId)
        .neq("result", "pending")
        .limit(5000),
    ]);

    const wordMap = new Map(allWords.map((w) => [w.id, w]));
    const dailyMap = new Map((dailyRows || []).map((r) => [r.stat_date, r]));

    const last30 = getLastNDaysBeijing(30).map((date) => {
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

    // Spelling error counts per word (zh2en / listen) + direction accuracy comparison
    const spellingWrongMap = new Map<number, number>();
    const directionStats = {
      zh2en: { attempts: 0, correct: 0 },
      en2zh: { attempts: 0, correct: 0 },
      listen: { attempts: 0, correct: 0 },
      flashcard: { attempts: 0, correct: 0 },
    };

    for (const item of recentItems || []) {
      const qt = item.question_type as keyof typeof directionStats;
      if (directionStats[qt]) {
        directionStats[qt].attempts++;
        if (item.result === "correct") directionStats[qt].correct++;
      }
      if (
        (item.question_type === "zh2en" || item.question_type === "listen") &&
        item.result === "wrong"
      ) {
        spellingWrongMap.set(item.word_id, (spellingWrongMap.get(item.word_id) || 0) + 1);
      }
    }

    const topMisspelled = Array.from(spellingWrongMap.entries())
      .map(([wordId, count]) => {
        const w = wordMap.get(wordId);
        return w
          ? {
              word_id: wordId,
              word: w.word,
              meanings: w.meanings,
              phonetic: w.phonetic,
              total_frequency: w.total_frequency,
              spelling_wrong_count: count,
              total_wrong_count: statsMap.get(wordId)?.wrong_count ?? count,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.spelling_wrong_count - a.spelling_wrong_count)
      .slice(0, 20);

    const topHighFreqWrong = Array.from(statsMap.values())
      .filter((st) => st.wrong_count > 0 && (wordMap.get(st.word_id)?.total_frequency ?? 0) >= 5)
      .map((st) => {
        const w = wordMap.get(st.word_id)!;
        return {
          word_id: st.word_id,
          word: w.word,
          meanings: w.meanings,
          phonetic: w.phonetic,
          total_frequency: w.total_frequency,
          wrong_count: st.wrong_count,
          unfamiliar_count: st.unfamiliar_count,
          accuracy:
            st.total_attempts > 0
              ? Math.round((st.correct_count / st.total_attempts) * 1000) / 10
              : 0,
        };
      })
      .sort((a, b) => b.wrong_count - a.wrong_count || b.total_frequency - a.total_frequency)
      .slice(0, 20);

    const topUnfamiliar = Array.from(statsMap.values())
      .filter((st) => st.unfamiliar_count > 0)
      .map((st) => {
        const w = wordMap.get(st.word_id);
        return w
          ? {
              word_id: st.word_id,
              word: w.word,
              meanings: w.meanings,
              phonetic: w.phonetic,
              total_frequency: w.total_frequency,
              unfamiliar_count: st.unfamiliar_count,
              wrong_count: st.wrong_count,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.unfamiliar_count - a.unfamiliar_count || b.total_frequency - a.total_frequency)
      .slice(0, 20);

    const levelMastery = (["A", "B", "C", "G"] as const).map((lvl) => {
      const inLevel = allWords.filter((w) => w.original_level === lvl);
      const mastered = inLevel.filter(
        (w) => statsMap.get(w.id)?.mastery_level === "mastered"
      ).length;
      const studied = inLevel.filter((w) => {
        const m = statsMap.get(w.id)?.mastery_level;
        return m && m !== "unlearned";
      }).length;
      return {
        level: `${lvl}类`,
        total: inLevel.length,
        studied,
        mastered,
        masteryRate: inLevel.length > 0 ? Math.round((mastered / inLevel.length) * 1000) / 10 : 0,
      };
    });

    const directionComparison = [
      {
        name: "中译英拼写",
        attempts: directionStats.zh2en.attempts,
        correct: directionStats.zh2en.correct,
        accuracy:
          directionStats.zh2en.attempts > 0
            ? Math.round((directionStats.zh2en.correct / directionStats.zh2en.attempts) * 1000) / 10
            : 0,
      },
      {
        name: "英译中释义",
        attempts: directionStats.en2zh.attempts,
        correct: directionStats.en2zh.correct,
        accuracy:
          directionStats.en2zh.attempts > 0
            ? Math.round((directionStats.en2zh.correct / directionStats.en2zh.attempts) * 1000) / 10
            : 0,
      },
      {
        name: "听音拼写",
        attempts: directionStats.listen.attempts,
        correct: directionStats.listen.correct,
        accuracy:
          directionStats.listen.attempts > 0
            ? Math.round((directionStats.listen.correct / directionStats.listen.attempts) * 1000) / 10
            : 0,
      },
    ];

    return NextResponse.json({
      trend7: last30.slice(-7),
      trend30: last30,
      topMisspelled,
      topHighFreqWrong,
      topUnfamiliar,
      levelMastery,
      directionComparison,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "加载学习分析数据失败" }, { status: 500 });
  }
}
