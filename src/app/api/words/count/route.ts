import { NextResponse } from "next/server";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchWordsWithUserState } from "@/lib/supabase/queries";
import { filterWordsByPreferences } from "@/lib/practice/generator";
import type { PracticePreferences } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const prefs = (await request.json()) as PracticePreferences;
    const allWords = await fetchWordsWithUserState(ctx.userId);
    const filtered = filterWordsByPreferences(allWords, prefs);

    const highFreq = filtered.filter((w) => w.total_frequency >= 5).length;
    const mediumFreq = filtered.filter((w) => w.total_frequency >= 2 && w.total_frequency <= 4).length;
    const lowFreq = filtered.filter((w) => w.total_frequency === 1).length;
    const supplement = filtered.filter((w) => w.total_frequency === 0).length;

    return NextResponse.json({
      availableCount: filtered.length,
      breakdown: { highFreq, mediumFreq, lowFreq, supplement },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "统计可用词汇数失败" }, { status: 500 });
  }
}
