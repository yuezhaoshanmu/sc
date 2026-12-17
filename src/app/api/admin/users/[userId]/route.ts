import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAdminUser } from "@/lib/supabase/auth-helpers";
import { fetchAllWordsFromDb } from "@/lib/supabase/queries";
import { getLastNDaysBeijing, isOnlineFromLastActive } from "@/lib/time";
import { maskIpAddress } from "@/lib/tracking/ip";
import { ONLINE_THRESHOLD_SECONDS } from "@/lib/constants";

export async function GET(
  _request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    await requireAdminUser();
    const { userId } = await context.params;
    const admin = createAdminSupabaseClient();

    const [
      { data: profile },
      { data: roleRow },
      { data: loginLogs },
      { data: dailyRows },
      { data: wordStats },
      allWords,
    ] = await Promise.all([
      admin.from("profiles").select("*").eq("id", userId).maybeSingle(),
      admin.from("user_roles").select("role").eq("user_id", userId).maybeSingle(),
      admin
        .from("login_logs")
        .select("id, ip_address, device_type, os_name, browser_name, browser_version, logged_in_at, expires_at")
        .eq("user_id", userId)
        .order("logged_in_at", { ascending: false })
        .limit(50),
      admin
        .from("daily_stats")
        .select("*")
        .eq("user_id", userId)
        .order("stat_date", { ascending: true })
        .limit(60),
      admin
        .from("user_word_stats")
        .select("word_id, mastery_level, total_attempts, correct_count, wrong_count")
        .eq("user_id", userId),
      fetchAllWordsFromDb(),
    ]);

    if (!profile) {
      return NextResponse.json({ error: "未找到该用户" }, { status: 404 });
    }

    const dailyMap = new Map((dailyRows || []).map((r) => [r.stat_date, r]));
    const last30Keys = getLastNDaysBeijing(30);
    const trend30 = last30Keys.map((date) => {
      const r = dailyMap.get(date);
      const attempts = r?.attempts_count ?? 0;
      const correct = r?.correct_count ?? 0;
      return {
        date,
        label: date.slice(5),
        practiceSeconds: r?.practice_active_seconds ?? 0,
        siteSeconds: r?.site_active_seconds ?? 0,
        sessionsCompleted: r?.sessions_completed ?? 0,
        attempts,
        accuracy: attempts > 0 ? Math.round((correct / attempts) * 1000) / 10 : 0,
      };
    });

    const duration7d = trend30.slice(-7).reduce((acc, d) => acc + d.practiceSeconds, 0);
    const duration30d = trend30.reduce((acc, d) => acc + d.practiceSeconds, 0);

    const statMap = new Map((wordStats || []).map((s) => [s.word_id, s]));
    const levelProgress = (["A", "B", "C", "G"] as const).map((lvl) => {
      const inLevel = allWords.filter((w) => w.original_level === lvl);
      const mastered = inLevel.filter((w) => statMap.get(w.id)?.mastery_level === "mastered").length;
      const studied = inLevel.filter((w) => {
        const m = statMap.get(w.id)?.mastery_level;
        return m && m !== "unlearned";
      }).length;
      return {
        level: lvl,
        total: inLevel.length,
        studied,
        mastered,
      };
    });

    const maskedLoginLogs = (loginLogs || []).map((log) => ({
      id: log.id,
      masked_ip: maskIpAddress(log.ip_address),
      device_type: log.device_type,
      os_name: log.os_name,
      browser_name: log.browser_name,
      browser_version: log.browser_version,
      logged_in_at: log.logged_in_at,
      expires_at: log.expires_at,
    }));

    return NextResponse.json({
      user: {
        id: profile.id,
        username: profile.username,
        role: roleRow?.role || "user",
        created_at: profile.created_at,
        last_login_at: profile.last_login_at,
        last_active_at: profile.last_active_at,
        is_online: isOnlineFromLastActive(profile.last_active_at, ONLINE_THRESHOLD_SECONDS),
        login_count: profile.login_count,
        daily_goal: profile.daily_goal,
        exam_date: profile.exam_date,
        total_site_seconds: Number(profile.total_site_seconds || 0),
        total_practice_seconds: Number(profile.total_practice_seconds || 0),
      },
      durations: {
        last7dPracticeSeconds: duration7d,
        last30dPracticeSeconds: duration30d,
        totalPracticeSeconds: Number(profile.total_practice_seconds || 0),
        totalSiteSeconds: Number(profile.total_site_seconds || 0),
      },
      levelProgress,
      trend30,
      loginLogs: maskedLoginLogs,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "加载用户详情失败" }, { status: 500 });
  }
}
