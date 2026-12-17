import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAdminUser } from "@/lib/supabase/auth-helpers";
import { fetchAllWordsFromDb } from "@/lib/supabase/queries";
import { getBeijingDateKey, isOnlineFromLastActive } from "@/lib/time";
import { ONLINE_THRESHOLD_SECONDS } from "@/lib/constants";

export async function GET(request: Request) {
  try {
    await requireAdminUser();
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get("startDate") || "";
    const endDate = searchParams.get("endDate") || "";

    const admin = createAdminSupabaseClient();
    const todayKey = getBeijingDateKey();
    const nowMs = Date.now();
    const day7Ago = getBeijingDateKey(new Date(nowMs - 6 * 86400_000));
    const day30Ago = getBeijingDateKey(new Date(nowMs - 29 * 86400_000));

    let dailyQuery = admin.from("daily_stats").select("*");
    if (startDate) dailyQuery = dailyQuery.gte("stat_date", startDate);
    if (endDate) dailyQuery = dailyQuery.lte("stat_date", endDate);

    const [
      { data: profiles },
      { data: dailyRows },
      { data: allDailyForActive },
      { data: wordStats },
      allWords,
    ] = await Promise.all([
      admin.from("profiles").select("id, created_at, last_active_at, total_practice_seconds, total_site_seconds"),
      dailyQuery,
      admin
        .from("daily_stats")
        .select("user_id, stat_date, attempts_count, practice_active_seconds, site_active_seconds, sessions_completed")
        .gte("stat_date", day30Ago),
      admin
        .from("user_word_stats")
        .select("word_id, wrong_count, unfamiliar_count, total_attempts, correct_count")
        .gt("wrong_count", 0),
      fetchAllWordsFromDb(),
    ]);

    const profileList = profiles || [];
    const totalUsers = profileList.length;
    const todayNewUsers = profileList.filter(
      (p) => getBeijingDateKey(new Date(p.created_at)) === todayKey
    ).length;
    const onlineUsers = profileList.filter((p) =>
      isOnlineFromLastActive(p.last_active_at, ONLINE_THRESHOLD_SECONDS, nowMs)
    ).length;

    const activeTodaySet = new Set<string>();
    const active7dSet = new Set<string>();
    const active30dSet = new Set<string>();
    let todayPracticeSeconds = 0;
    let todaySessionsCompleted = 0;

    for (const r of allDailyForActive || []) {
      const isAct = (r.attempts_count || 0) > 0 || (r.site_active_seconds || 0) > 0;
      if (!isAct) continue;
      active30dSet.add(r.user_id);
      if (r.stat_date >= day7Ago) active7dSet.add(r.user_id);
      if (r.stat_date === todayKey) {
        activeTodaySet.add(r.user_id);
        todayPracticeSeconds += r.practice_active_seconds || 0;
        todaySessionsCompleted += r.sessions_completed || 0;
      }
    }

    // Filtered range or all-time aggregates
    const rangeDaily = dailyRows || [];
    const totalPracticeSeconds =
      startDate || endDate
        ? rangeDaily.reduce((acc, r) => acc + (r.practice_active_seconds || 0), 0)
        : profileList.reduce((acc, p) => acc + Number(p.total_practice_seconds || 0), 0);

    const totalAttempts = rangeDaily.reduce((acc, r) => acc + (r.attempts_count || 0), 0);
    const totalCorrect = rangeDaily.reduce((acc, r) => acc + (r.correct_count || 0), 0);
    const platformAccuracy =
      totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 1000) / 10 : 0;

    // Platform TOP 20 most error-prone words
    const wordAgg = new Map<
      number,
      { wrong: number; unfamiliar: number; attempts: number; correct: number; users: number }
    >();
    for (const st of wordStats || []) {
      const prev = wordAgg.get(st.word_id) || {
        wrong: 0,
        unfamiliar: 0,
        attempts: 0,
        correct: 0,
        users: 0,
      };
      prev.wrong += st.wrong_count || 0;
      prev.unfamiliar += st.unfamiliar_count || 0;
      prev.attempts += st.total_attempts || 0;
      prev.correct += st.correct_count || 0;
      prev.users += 1;
      wordAgg.set(st.word_id, prev);
    }

    const wordMap = new Map(allWords.map((w) => [w.id, w]));
    const topWrongWords = Array.from(wordAgg.entries())
      .map(([wordId, agg]) => {
        const w = wordMap.get(wordId);
        return w
          ? {
              word_id: wordId,
              word: w.word,
              meanings: w.meanings,
              phonetic: w.phonetic,
              original_level: w.original_level,
              total_frequency: w.total_frequency,
              total_wrong: agg.wrong,
              total_unfamiliar: agg.unfamiliar,
              affected_users: agg.users,
              accuracy:
                agg.attempts > 0 ? Math.round((agg.correct / agg.attempts) * 1000) / 10 : 0,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.total_wrong - a.total_wrong)
      .slice(0, 20);

    return NextResponse.json({
      stats: {
        totalUsers,
        todayNewUsers,
        todayActiveUsers: activeTodaySet.size,
        active7dUsers: active7dSet.size,
        active30dUsers: active30dSet.size,
        onlineUsers,
        todayPracticeSeconds,
        totalPracticeSeconds,
        todaySessionsCompleted,
        totalAttempts,
        platformAccuracy,
      },
      topWrongWords,
      methodology: {
        onlineDefinition: `最近 ${ONLINE_THRESHOLD_SECONDS} 秒内收到有效页面活动心跳计为在线，属于近似实时统计。`,
        durationDefinition:
          "仅在页面可见且存在真实交互活动时每 30 秒上报一次，切后台或超过 5 分钟无操作暂停计时，且服务端按 30 秒时间桶去重防止多标签页/多设备重复累计。",
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Admin overview error:", err);
    return NextResponse.json({ error: "加载管理员概览失败" }, { status: 500 });
  }
}
