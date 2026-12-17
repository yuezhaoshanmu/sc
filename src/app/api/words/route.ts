import { NextResponse } from "next/server";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { fetchWordsWithUserState } from "@/lib/supabase/queries";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { searchParams } = new URL(request.url);

    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const firstLetter = (searchParams.get("letter") || "").trim().toLowerCase();
    const level = searchParams.get("level") || "all"; // all | A | B | C | G
    const group = searchParams.get("group") || "all"; // e.g. A01
    const freqTier = searchParams.get("freqTier") || "all"; // all | ultra_high | high | medium | low | supplement
    const minFreqParam = searchParams.get("minFreq");
    const maxFreqParam = searchParams.get("maxFreq");
    const minYears = Number(searchParams.get("minYears") || 0);
    const exactYears = searchParams.get("exactYears");
    const mastery = searchParams.get("mastery") || "all"; // all | unlearned | unfamiliar | learning | familiar | mastered | unmastered
    const favorite = searchParams.get("favorite") || "all"; // all | yes | no
    const unfamiliar = searchParams.get("unfamiliar") || "all"; // all | yes | no
    const sortBy = searchParams.get("sort") || "freq_desc"; // freq_desc | years_desc | wrong_desc | accuracy_asc | last_studied_desc | alpha_asc
    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const pageSize = Math.min(100, Math.max(10, Number(searchParams.get("pageSize") || 50)));

    const allWords = await fetchWordsWithUserState(ctx.userId);

    // Pre-compute global frequency rank (same freq -> more years -> alpha)
    const ranked = [...allWords].sort(
      (a, b) =>
        b.total_frequency - a.total_frequency ||
        b.year_count - a.year_count ||
        a.word.localeCompare(b.word)
    );
    const rankMap = new Map<number, number>();
    ranked.forEach((w, idx) => rankMap.set(w.id, idx + 1));

    let filtered = allWords.filter((w) => {
      if (q) {
        const wLower = w.word.toLowerCase();
        const formKeys = Object.keys(w.word_forms || {}).map((k) => k.toLowerCase());
        const matchWord = wLower.includes(q);
        const matchMeaning = w.meanings.toLowerCase().includes(q);
        const matchForms = formKeys.some((fk) => fk === q || fk.includes(q));
        const matchHomophonic = w.chinese_pronunciation.includes(q);
        if (!matchWord && !matchMeaning && !matchForms && !matchHomophonic) return false;
      }

      if (firstLetter && !w.word.toLowerCase().startsWith(firstLetter)) return false;
      if (level !== "all" && w.original_level !== level) return false;
      if (group !== "all" && w.original_group !== group) return false;

      if (freqTier === "ultra_high" && w.total_frequency < 10) return false;
      if (freqTier === "high" && (w.total_frequency < 5 || w.total_frequency > 9)) return false;
      if (freqTier === "medium" && (w.total_frequency < 2 || w.total_frequency > 4)) return false;
      if (freqTier === "low" && w.total_frequency !== 1) return false;
      if (freqTier === "supplement" && w.total_frequency !== 0) return false;

      if (minFreqParam !== null && minFreqParam !== "" && w.total_frequency < Number(minFreqParam)) {
        return false;
      }
      if (maxFreqParam !== null && maxFreqParam !== "" && w.total_frequency > Number(maxFreqParam)) {
        return false;
      }

      if (exactYears !== null && exactYears !== "") {
        if (w.year_count !== Number(exactYears)) return false;
      } else if (minYears > 0 && w.year_count < minYears) {
        return false;
      }

      const curMastery = w.user_stat?.mastery_level ?? "unlearned";
      if (mastery === "unmastered") {
        if (curMastery === "mastered") return false;
      } else if (mastery !== "all" && curMastery !== mastery) {
        return false;
      }

      if (favorite === "yes" && !w.is_favorite) return false;
      if (favorite === "no" && w.is_favorite) return false;

      const isUnf = Boolean(w.user_stat?.is_unfamiliar);
      if (unfamiliar === "yes" && !isUnf) return false;
      if (unfamiliar === "no" && isUnf) return false;

      return true;
    });

    // Relevance boost when searching by query
    if (q) {
      const qRank = (w: (typeof filtered)[number]) => {
        const wl = w.word.toLowerCase();
        if (wl === q) return 0;
        if (Object.keys(w.word_forms || {}).some((fk) => fk.toLowerCase() === q)) return 1;
        if (wl.startsWith(q)) return 2;
        return 3;
      };
      filtered.sort(
        (a, b) =>
          qRank(a) - qRank(b) ||
          b.total_frequency - a.total_frequency ||
          a.word.localeCompare(b.word)
      );
    } else {
      filtered.sort((a, b) => {
        switch (sortBy) {
          case "years_desc":
            return (
              b.year_count - a.year_count ||
              b.total_frequency - a.total_frequency ||
              a.word.localeCompare(b.word)
            );
          case "wrong_desc":
            return (
              (b.user_stat?.wrong_count ?? 0) - (a.user_stat?.wrong_count ?? 0) ||
              b.total_frequency - a.total_frequency
            );
          case "accuracy_asc": {
            const accA = a.user_stat?.total_attempts
              ? a.user_stat.correct_count / a.user_stat.total_attempts
              : 2;
            const accB = b.user_stat?.total_attempts
              ? b.user_stat.correct_count / b.user_stat.total_attempts
              : 2;
            return accA - accB || b.total_frequency - a.total_frequency;
          }
          case "last_studied_desc": {
            const tA = a.user_stat?.last_studied_at ? Date.parse(a.user_stat.last_studied_at) : 0;
            const tB = b.user_stat?.last_studied_at ? Date.parse(b.user_stat.last_studied_at) : 0;
            return tB - tA || b.total_frequency - a.total_frequency;
          }
          case "alpha_asc":
            return a.word.localeCompare(b.word);
          case "group_asc":
            return a.id - b.id;
          case "freq_desc":
          default:
            return (
              b.total_frequency - a.total_frequency ||
              b.year_count - a.year_count ||
              a.word.localeCompare(b.word)
            );
        }
      });
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const items = filtered
      .slice((safePage - 1) * pageSize, safePage * pageSize)
      .map((w) => ({
        ...w,
        frequency_rank: rankMap.get(w.id) ?? w.id,
      }));

    return NextResponse.json({
      items,
      pagination: {
        page: safePage,
        pageSize,
        total,
        totalPages,
      },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Words GET error:", err);
    return NextResponse.json({ error: "加载词库失败，请稍后重试" }, { status: 500 });
  }
}
