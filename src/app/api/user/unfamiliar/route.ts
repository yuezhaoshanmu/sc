import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchUserUnfamiliarStats, getCorpusBundle } from "@/lib/supabase/queries";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { searchParams } = new URL(request.url);
    const tab = searchParams.get("tab") === "history" ? "history" : "active";
    const sortBy = searchParams.get("sort") || "unfamiliar_desc";

    const [bundle, stats] = await Promise.all([
      getCorpusBundle(),
      fetchUserUnfamiliarStats(ctx.userId, tab),
    ]);

    const items = stats
      .map((st) => {
        const w = bundle.byId.get(st.word_id);
        return w ? { ...w, user_stat: st } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => {
        if (sortBy === "freq_desc") {
          return (
            b.total_frequency - a.total_frequency ||
            b.user_stat.unfamiliar_count - a.user_stat.unfamiliar_count
          );
        }
        if (sortBy === "recent") {
          return (
            (b.user_stat.last_unfamiliar_at ? Date.parse(b.user_stat.last_unfamiliar_at) : 0) -
            (a.user_stat.last_unfamiliar_at ? Date.parse(a.user_stat.last_unfamiliar_at) : 0)
          );
        }
        return (
          b.user_stat.unfamiliar_count - a.user_stat.unfamiliar_count ||
          b.total_frequency - a.total_frequency
        );
      });

    return NextResponse.json(
      { items, total: items.length },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "加载不熟词汇失败" }, { status: 500 });
  }
}

const patchSchema = z.object({
  wordId: z.number().int().positive(),
  isUnfamiliar: z.boolean(),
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
    const { data: existing } = await admin
      .from("user_word_stats")
      .select("mastery_level")
      .eq("user_id", ctx.userId)
      .eq("word_id", parsed.data.wordId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "未找到该单词记录" }, { status: 404 });
    }

    const nextMastery = parsed.data.isUnfamiliar
      ? "unfamiliar"
      : existing.mastery_level === "unfamiliar"
      ? "learning"
      : existing.mastery_level;

    await admin
      .from("user_word_stats")
      .update({
        is_unfamiliar: parsed.data.isUnfamiliar,
        mastery_level: nextMastery,
      })
      .eq("user_id", ctx.userId)
      .eq("word_id", parsed.data.wordId);

    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "更新不熟状态失败" }, { status: 500 });
  }
}
