import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchWordsWithUserState } from "@/lib/supabase/queries";
import { formatBeijingDateTime } from "@/lib/time";
import { MASTERY_LABELS, MODE_LABELS } from "@/lib/constants";
import type { MasteryLevel, PracticeMode } from "@/lib/types";

function escapeCsvCell(val: string | number | null | undefined): string {
  const str = String(val ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "wrong_words";

    const bom = "\uFEFF";

    if (type === "records") {
      const admin = createAdminSupabaseClient();
      const { data: sessions } = await admin
        .from("practice_sessions")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("started_at", { ascending: false })
        .limit(500);

      const header = [
        "练习ID",
        "开始时间(北京时间)",
        "练习标题",
        "练习模式",
        "计划题数",
        "已完成",
        "独立答对",
        "错误",
        "不熟",
        "借助提示",
        "独立答对率(%)",
        "有效学习时长(秒)",
        "状态",
      ];

      const rows = (sessions || []).map((s) => [
        s.id,
        formatBeijingDateTime(s.started_at),
        s.title,
        MODE_LABELS[s.mode as PracticeMode]?.name || s.mode,
        s.planned_count,
        s.completed_count,
        s.correct_count,
        s.wrong_count,
        s.unfamiliar_count,
        s.hinted_count,
        s.accuracy,
        s.active_duration_seconds,
        s.status,
      ]);

      const csv =
        bom +
        [header, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");

      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="lexi-practice-records.csv"`,
        },
      });
    }

    // Default: export wrong words & unfamiliar stats
    const words = await fetchWordsWithUserState(ctx.userId);
    const wrongList = words
      .filter((w) => w.user_stat && (w.user_stat.wrong_count > 0 || w.user_stat.unfamiliar_count > 0))
      .sort((a, b) => (b.user_stat?.wrong_count ?? 0) - (a.user_stat?.wrong_count ?? 0));

    const header = [
      "排名",
      "英文单词",
      "音标",
      "中文谐音",
      "中文释义",
      "原文档等级",
      "真题累计频次",
      "累计练习次数",
      "累计答错次数",
      "累计不熟次数",
      "独立答对次数",
      "独立正确率(%)",
      "当前掌握状态",
      "最近错误时间(北京时间)",
    ];

    const rows = wrongList.map((w, idx) => {
      const st = w.user_stat!;
      const acc =
        st.total_attempts > 0
          ? Math.round((st.correct_count / st.total_attempts) * 1000) / 10
          : 0;
      return [
        idx + 1,
        w.word,
        `/${w.phonetic}/`,
        w.chinese_pronunciation,
        w.meanings,
        `${w.original_level}类`,
        w.total_frequency,
        st.total_attempts,
        st.wrong_count,
        st.unfamiliar_count,
        st.correct_count,
        acc,
        MASTERY_LABELS[st.mastery_level as MasteryLevel]?.label || st.mastery_level,
        formatBeijingDateTime(st.last_wrong_at),
      ];
    });

    const csv =
      bom +
      [header, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="lexi-wrong-words.csv"`,
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "导出 CSV 失败" }, { status: 500 });
  }
}
