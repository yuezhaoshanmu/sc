import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchUserWrongStats, getCorpusBundle } from "@/lib/supabase/queries";
import { getBeijingDateKey } from "@/lib/time";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { searchParams } = new URL(request.url);
    const filter = searchParams.get("filter") || "all";

    const [bundle, wrongStats] = await Promise.all([
      getCorpusBundle(),
      fetchUserWrongStats(ctx.userId),
    ]);

    const todayKey = getBeijingDateKey();
    const nowMs = Date.now();

    const wrongWords = wrongStats
      .map((st) => {
        const w = bundle.byId.get(st.word_id);
        return w ? { ...w, user_stat: st } : null;
      })
      .filter((w): w is NonNullable<typeof w> => {
        if (!w) return false;
        const st = w.user_stat;
        switch (filter) {
          case "today":
            return st.last_wrong_at
              ? getBeijingDateKey(new Date(st.last_wrong_at)) === todayKey
              : false;
          case "7d":
            return st.last_wrong_at
              ? nowMs - Date.parse(st.last_wrong_at) <= 7 * 86400_000
              : false;
          case "30d":
            return st.last_wrong_at
              ? nowMs - Date.parse(st.last_wrong_at) <= 30 * 86400_000
              : false;
          case "high_freq":
            return w.total_frequency >= 5;
          case "wrong_3plus":
            return st.wrong_count >= 3;
          case "wrong_5plus":
            return st.wrong_count >= 5;
          case "unmastered":
            return st.mastery_level !== "mastered" && st.in_wrong_book;
          case "mastered":
            return st.mastery_level === "mastered";
          case "active":
            return st.in_wrong_book;
          case "all":
          default:
            return true;
        }
      })
      .sort(
        (a, b) =>
          b.user_stat.wrong_count - a.user_stat.wrong_count ||
          (b.user_stat.last_wrong_at ? Date.parse(b.user_stat.last_wrong_at) : 0) -
            (a.user_stat.last_wrong_at ? Date.parse(a.user_stat.last_wrong_at) : 0)
      );

    return NextResponse.json(
      {
        items: wrongWords,
        total: wrongWords.length,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "加载错词本失败" }, { status: 500 });
  }
}

const patchSchema = z.object({
  wordId: z.number().int().positive(),
  inWrongBook: z.boolean(),
});

export async function PATCH(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const body = await request.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "参数错误" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { error } = await admin
      .from("user_word_stats")
      .update({ in_wrong_book: parsed.data.inWrongBook })
      .eq("user_id", ctx.userId)
      .eq("word_id", parsed.data.wordId);

    if (error) {
      return NextResponse.json({ error: "更新错词状态失败" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "操作失败" }, { status: 500 });
  }
}
