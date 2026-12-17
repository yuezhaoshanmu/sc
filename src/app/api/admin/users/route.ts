import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAdminUser } from "@/lib/supabase/auth-helpers";
import { getBeijingDateKey, isOnlineFromLastActive } from "@/lib/time";
import { maskIpAddress } from "@/lib/tracking/ip";
import { ONLINE_THRESHOLD_SECONDS } from "@/lib/constants";

export async function GET(request: Request) {
  try {
    await requireAdminUser();
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const sortBy = searchParams.get("sort") || "created_desc";
    const statusFilter = searchParams.get("status") || "all"; // all | online | active_today | inactive

    const admin = createAdminSupabaseClient();
    const todayKey = getBeijingDateKey();
    const nowMs = Date.now();

    const [
      { data: profiles },
      { data: roles },
      { data: loginLogs },
      { data: todayDaily },
      { data: sessions },
      { data: wordStats },
    ] = await Promise.all([
      admin.from("profiles").select("*").order("created_at", { ascending: false }),
      admin.from("user_roles").select("user_id, role"),
      admin
        .from("login_logs")
        .select("user_id, ip_address, device_type, os_name, browser_name, browser_version, logged_in_at")
        .order("logged_in_at", { ascending: false })
        .limit(5000),
      admin
        .from("daily_stats")
        .select("user_id, site_active_seconds, practice_active_seconds")
        .eq("stat_date", todayKey),
      admin.from("practice_sessions").select("user_id"),
      admin
        .from("user_word_stats")
        .select("user_id, total_attempts, correct_count, mastery_level"),
    ]);

    const roleMap = new Map((roles || []).map((r) => [r.user_id, r.role]));
    const latestLoginMap = new Map<
      string,
      {
        ip_address: string | null;
        device_type: string;
        os_name: string;
        browser_name: string;
        browser_version: string;
      }
    >();
    for (const log of loginLogs || []) {
      if (!latestLoginMap.has(log.user_id)) {
        latestLoginMap.set(log.user_id, log);
      }
    }

    const todayMap = new Map((todayDaily || []).map((d) => [d.user_id, d]));
    const sessCountMap = new Map<string, number>();
    for (const s of sessions || []) {
      sessCountMap.set(s.user_id, (sessCountMap.get(s.user_id) || 0) + 1);
    }

    const statsAgg = new Map<
      string,
      { attempts: number; correct: number; studied: number; mastered: number }
    >();
    for (const st of wordStats || []) {
      const prev = statsAgg.get(st.user_id) || {
        attempts: 0,
        correct: 0,
        studied: 0,
        mastered: 0,
      };
      prev.attempts += st.total_attempts || 0;
      prev.correct += st.correct_count || 0;
      if (st.mastery_level !== "unlearned") prev.studied += 1;
      if (st.mastery_level === "mastered") prev.mastered += 1;
      statsAgg.set(st.user_id, prev);
    }

    let users = (profiles || []).map((p) => {
      const login = latestLoginMap.get(p.id);
      const td = todayMap.get(p.id);
      const st = statsAgg.get(p.id) || { attempts: 0, correct: 0, studied: 0, mastered: 0 };
      const isOnline = isOnlineFromLastActive(p.last_active_at, ONLINE_THRESHOLD_SECONDS, nowMs);
      const isActiveToday = Boolean(
        td && ((td.site_active_seconds || 0) > 0 || (td.practice_active_seconds || 0) > 0)
      );

      return {
        id: p.id,
        username: p.username,
        role: roleMap.get(p.id) || "user",
        created_at: p.created_at,
        last_login_at: p.last_login_at,
        last_active_at: p.last_active_at,
        is_online: isOnline,
        is_active_today: isActiveToday,
        masked_ip: maskIpAddress(login?.ip_address),
        device_type: login?.device_type || "未知",
        os_name: login?.os_name || "未知",
        browser: login?.browser_name
          ? `${login.browser_name}${login.browser_version ? ` ${login.browser_version}` : ""}`
          : "未知",
        login_count: p.login_count || 0,
        today_active_seconds: td?.site_active_seconds || 0,
        total_site_seconds: Number(p.total_site_seconds || 0),
        total_practice_seconds: Number(p.total_practice_seconds || 0),
        total_attempts: st.attempts,
        total_sessions: sessCountMap.get(p.id) || 0,
        studied_words: st.studied,
        mastered_words: st.mastered,
        accuracy: st.attempts > 0 ? Math.round((st.correct / st.attempts) * 1000) / 10 : 0,
      };
    });

    if (q) {
      users = users.filter(
        (u) => u.username.toLowerCase().includes(q) || u.id.toLowerCase().includes(q)
      );
    }

    if (statusFilter === "online") {
      users = users.filter((u) => u.is_online);
    } else if (statusFilter === "active_today") {
      users = users.filter((u) => u.is_active_today);
    } else if (statusFilter === "inactive") {
      users = users.filter((u) => !u.is_active_today);
    }

    users.sort((a, b) => {
      switch (sortBy) {
        case "last_login_desc":
          return (
            (b.last_login_at ? Date.parse(b.last_login_at) : 0) -
            (a.last_login_at ? Date.parse(a.last_login_at) : 0)
          );
        case "duration_desc":
          return b.total_practice_seconds - a.total_practice_seconds;
        case "mastered_desc":
          return b.mastered_words - a.mastered_words || b.studied_words - a.studied_words;
        case "created_desc":
        default:
          return Date.parse(b.created_at) - Date.parse(a.created_at);
      }
    });

    return NextResponse.json({
      users,
      total: users.length,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Admin users GET error:", err);
    return NextResponse.json({ error: "加载用户列表失败" }, { status: 500 });
  }
}
