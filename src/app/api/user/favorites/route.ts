import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchUserFavoriteIds, getCorpusBundle } from "@/lib/supabase/queries";

export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();

    const [bundle, favSet] = await Promise.all([
      getCorpusBundle(),
      fetchUserFavoriteIds(ctx.userId),
    ]);

    const favIds = Array.from(favSet);
    if (favIds.length === 0) {
      return NextResponse.json({ items: [], total: 0 });
    }

    const { data: stats } = await admin
      .from("user_word_stats")
      .select("word_id, mastery_level, wrong_count, unfamiliar_count, total_attempts, correct_count, next_review_at, is_unfamiliar")
      .eq("user_id", ctx.userId)
      .in("word_id", favIds);

    const statMap = new Map((stats || []).map((s) => [s.word_id, s]));

    const items = favIds
      .map((id) => {
        const w = bundle.byId.get(id);
        if (!w) return null;
        return {
          ...w,
          is_favorite: true,
          user_stat: statMap.get(id) ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.total_frequency - a.total_frequency || a.word.localeCompare(b.word));

    return NextResponse.json(
      { items, total: items.length },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "加载收藏词汇失败" }, { status: 500 });
  }
}

const toggleSchema = z.object({
  wordId: z.number().int().positive(),
  favorite: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const body = await request.json();
    const parsed = toggleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "参数错误" }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { wordId, favorite } = parsed.data;

    let shouldBeFav: boolean;
    if (favorite !== undefined) {
      shouldBeFav = favorite;
    } else {
      const { data: existing } = await admin
        .from("favorites")
        .select("word_id")
        .eq("user_id", ctx.userId)
        .eq("word_id", wordId)
        .maybeSingle();
      shouldBeFav = !existing;
    }

    if (shouldBeFav) {
      await admin
        .from("favorites")
        .upsert({ user_id: ctx.userId, word_id: wordId }, { onConflict: "user_id,word_id" });
    } else {
      await admin
        .from("favorites")
        .delete()
        .eq("user_id", ctx.userId)
        .eq("word_id", wordId);
    }

    return NextResponse.json({ success: true, isFavorite: shouldBeFav });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "更新收藏状态失败" }, { status: 500 });
  }
}
