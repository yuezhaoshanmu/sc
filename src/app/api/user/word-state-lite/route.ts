import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchUserFavoriteIds, fetchUserWordStatsMap } from "@/lib/supabase/queries";
import { DEFAULT_PRACTICE_PREFERENCES } from "@/lib/constants";

/**
 * Lightweight user-scoped word state & settings bundle for instant client-side
 * practice scope counting and wordbank filtering (<10ms local compute).
 * Never cached publicly; strictly scoped to authenticated user.
 */
export async function GET() {
  try {
    const ctx = await requireAuthenticatedUser();
    const admin = createAdminSupabaseClient();

    const [statsMap, favSet, { data: settings }] = await Promise.all([
      fetchUserWordStatsMap(ctx.userId),
      fetchUserFavoriteIds(ctx.userId),
      admin
        .from("user_settings")
        .select("practice_preferences, audio_accent, audio_rate, auto_play_audio, theme, mastery_rules")
        .eq("user_id", ctx.userId)
        .maybeSingle(),
    ]);

    // Compact per-word state keyed by word_id
    const stats: Record<
      number,
      {
        m: string; // mastery_level
        wc: number; // wrong_count
        uc: number; // unfamiliar_count
        ta: number; // total_attempts
        cc: number; // correct_count
        nr: string | null; // next_review_at
        ls: string | null; // last_studied_at
        lw: string | null; // last_wrong_at
        iw: boolean; // in_wrong_book
        iu: boolean; // is_unfamiliar
      }
    > = {};

    for (const [wordId, st] of statsMap.entries()) {
      stats[wordId] = {
        m: st.mastery_level,
        wc: st.wrong_count,
        uc: st.unfamiliar_count,
        ta: st.total_attempts,
        cc: st.correct_count,
        nr: st.next_review_at,
        ls: st.last_studied_at,
        lw: st.last_wrong_at,
        iw: st.in_wrong_book,
        iu: st.is_unfamiliar,
      };
    }

    return NextResponse.json(
      {
        userId: ctx.userId,
        stats,
        favoriteIds: Array.from(favSet),
        settings: settings || {
          practice_preferences: DEFAULT_PRACTICE_PREFERENCES,
          audio_accent: "en-US",
          audio_rate: 0.9,
          auto_play_audio: true,
          theme: "system",
          mastery_rules: {
            minDistinctDays: 3,
            minRecentIndependent: 3,
            requireBothDirections: true,
          },
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("word-state-lite GET error:", err);
    return NextResponse.json({ error: "加载个人词库状态失败" }, { status: 500 });
  }
}
