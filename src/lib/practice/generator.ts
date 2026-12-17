import { computeSmartPriorityScore } from "./srs";
import type {
  MasteryLevel,
  MixRatioPreset,
  PracticeMode,
  PracticePreferences,
  PracticeScope,
  QuestionType,
  WordWithUserStat,
} from "../types";

export interface GeneratedPracticePlan {
  words: WordWithUserStat[];
  questionTypes: QuestionType[];
  availableCount: number;
  warnings: string[];
  breakdown: {
    highFreqCount: number;
    lowFreqCount: number;
    mediumFreqCount: number;
    supplementCount: number;
  };
}

const MASTERY_RANK: Record<MasteryLevel, number> = {
  unfamiliar: 0,
  unlearned: 1,
  learning: 2,
  familiar: 3,
  mastered: 4,
};

function shuffleArray<T>(arr: T[], rng: () => number = Math.random): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function matchesScope(
  w: WordWithUserStat,
  scope: PracticeScope,
  prefs: PracticePreferences,
  now: Date = new Date()
): boolean {
  const stat = w.user_stat;
  const mastery = stat?.mastery_level ?? "unlearned";

  switch (scope) {
    case "all":
      return true;
    case "ultra_high":
      return w.total_frequency >= 10;
    case "high_freq":
      return w.total_frequency >= 5 && w.total_frequency <= 9;
    case "medium_freq":
      return w.total_frequency >= 2 && w.total_frequency <= 4;
    case "low_freq":
      return w.total_frequency === 1;
    case "supplement":
      return w.total_frequency === 0;
    case "high_low_mix":
      // High >= 5, Low == 1
      return w.total_frequency >= 5 || w.total_frequency === 1;
    case "full_band_mix":
      return true;
    case "custom_freq": {
      const minF = prefs.customMinFreq ?? 0;
      const maxF = prefs.customMaxFreq ?? 9999;
      return w.total_frequency >= minF && w.total_frequency <= maxF;
    }
    case "level_A":
      return w.original_level === "A";
    case "level_B":
      return w.original_level === "B";
    case "level_C":
      return w.original_level === "C";
    case "level_G":
      return w.original_level === "G";
    case "wrong_words":
      return Boolean(stat && (stat.wrong_count > 0 || stat.in_wrong_book));
    case "favorites":
      return Boolean(w.is_favorite);
    case "unfamiliar":
      return Boolean(stat && stat.is_unfamiliar);
    case "unlearned":
      return !stat || mastery === "unlearned";
    case "learned_unmastered":
      return Boolean(stat && mastery !== "unlearned" && mastery !== "mastered");
    case "due_review":
      return Boolean(
        stat &&
          stat.next_review_at &&
          Date.parse(stat.next_review_at) <= now.getTime()
      );
    case "custom_ids":
      return Boolean(prefs.customWordIds?.includes(w.id));
    default:
      return true;
  }
}

export function filterWordsByPreferences(
  allWords: WordWithUserStat[],
  prefs: PracticePreferences,
  now: Date = new Date()
): WordWithUserStat[] {
  const scopes = prefs.scopes?.length ? prefs.scopes : (["all"] as PracticeScope[]);

  // Union of selected scopes (so choosing level_A + wrong_words includes both),
  // plus optional minYearCount filter if set (> 0).
  const minYearCount = prefs.minYearCount ?? 0;

  return allWords.filter((w) => {
    if (minYearCount > 0 && w.year_count < minYearCount) {
      return false;
    }
    if (scopes.includes("custom_ids") && prefs.customWordIds?.length) {
      return prefs.customWordIds.includes(w.id);
    }
    return scopes.some((s) => matchesScope(w, s, prefs, now));
  });
}

function getHighRatio(preset: MixRatioPreset, customHighPercent?: number): number | null {
  switch (preset) {
    case "70_30":
      return 0.7;
    case "80_20":
      return 0.8;
    case "50_50":
      return 0.5;
    case "custom":
      return Math.max(0, Math.min(100, customHighPercent ?? 70)) / 100;
    case "random":
    default:
      return null;
  }
}

export function sortCandidates(
  words: WordWithUserStat[],
  sortBy: PracticePreferences["sortBy"],
  prioritizeUnmastered: boolean,
  examDate: string | null | undefined,
  now: Date = new Date(),
  rng: () => number = Math.random
): WordWithUserStat[] {
  const list = [...words];

  const unmasteredBoost = (w: WordWithUserStat) =>
    prioritizeUnmastered && w.user_stat?.mastery_level === "mastered" ? 1 : 0;

  if (sortBy === "random") {
    if (!prioritizeUnmastered) return shuffleArray(list, rng);
    const unmastered = shuffleArray(
      list.filter((w) => w.user_stat?.mastery_level !== "mastered"),
      rng
    );
    const mastered = shuffleArray(
      list.filter((w) => w.user_stat?.mastery_level === "mastered"),
      rng
    );
    return [...unmastered, ...mastered];
  }

  return list.sort((a, b) => {
    const ub = unmasteredBoost(a) - unmasteredBoost(b);
    if (ub !== 0) return ub;

    switch (sortBy) {
      case "freq_desc":
        return (
          b.total_frequency - a.total_frequency ||
          b.year_count - a.year_count ||
          a.word.localeCompare(b.word)
        );
      case "freq_asc":
        return (
          a.total_frequency - b.total_frequency ||
          a.year_count - b.year_count ||
          a.word.localeCompare(b.word)
        );
      case "alpha_asc":
        return a.word.localeCompare(b.word);
      case "wrong_desc":
        return (
          (b.user_stat?.wrong_count ?? 0) - (a.user_stat?.wrong_count ?? 0) ||
          (b.user_stat?.unfamiliar_count ?? 0) - (a.user_stat?.unfamiliar_count ?? 0) ||
          b.total_frequency - a.total_frequency
        );
      case "mastery_asc":
        return (
          MASTERY_RANK[a.user_stat?.mastery_level ?? "unlearned"] -
            MASTERY_RANK[b.user_stat?.mastery_level ?? "unlearned"] ||
          b.total_frequency - a.total_frequency
        );
      case "smart":
      default:
        return (
          computeSmartPriorityScore(b, b.user_stat, examDate, now) -
          computeSmartPriorityScore(a, a.user_stat, examDate, now)
        );
    }
  });
}

export function assignQuestionTypes(
  mode: PracticeMode,
  count: number,
  rng: () => number = Math.random
): QuestionType[] {
  if (mode === "mixed") {
    const zhCount = Math.ceil(count / 2);
    const enCount = count - zhCount;
    const types: QuestionType[] = [
      ...Array(zhCount).fill("zh2en"),
      ...Array(enCount).fill("en2zh"),
    ];
    return shuffleArray(types, rng);
  }
  return Array(count).fill(mode as QuestionType);
}

/**
 * Generates a non-duplicate, balanced practice plan matching user settings.
 */
export function generatePracticePlan(
  allWords: WordWithUserStat[],
  prefs: PracticePreferences,
  examDate?: string | null,
  now: Date = new Date(),
  rng: () => number = Math.random
): GeneratedPracticePlan {
  const warnings: string[] = [];
  const filtered = filterWordsByPreferences(allWords, prefs, now);
  const availableCount = filtered.length;

  if (availableCount === 0) {
    return {
      words: [],
      questionTypes: [],
      availableCount: 0,
      warnings: ["当前筛选条件下暂无可练习单词，请放宽词汇范围或筛选条件。"],
      breakdown: { highFreqCount: 0, lowFreqCount: 0, mediumFreqCount: 0, supplementCount: 0 },
    };
  }

  const desiredCount = Math.max(1, Math.min(prefs.count || 25, availableCount));
  if (prefs.count > availableCount) {
    warnings.push(
      `目标题数 ${prefs.count} 超过当前可练习词汇数（${availableCount} 词），已自动调整为 ${availableCount} 词。`
    );
  }

  const isHighLowMix = prefs.scopes.includes("high_low_mix");
  const isFullBandMix = prefs.scopes.includes("full_band_mix");
  const ratio = getHighRatio(prefs.mixRatio, prefs.customHighPercent);

  let selected: WordWithUserStat[] = [];

  if (isHighLowMix && ratio !== null) {
    // High (>=5) + Low (==1)
    const highPool = sortCandidates(
      filtered.filter((w) => w.total_frequency >= 5),
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );
    const lowPool = sortCandidates(
      filtered.filter((w) => w.total_frequency === 1),
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );
    const otherPool = sortCandidates(
      filtered.filter((w) => w.total_frequency !== 1 && w.total_frequency < 5),
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );

    const targetHigh = Math.round(desiredCount * ratio);
    const targetLow = desiredCount - targetHigh;

    const pickedHigh = highPool.slice(0, targetHigh);
    const pickedLow = lowPool.slice(0, targetLow);

    if (pickedHigh.length < targetHigh) {
      warnings.push(
        `高频词（≥5次）不足 ${targetHigh} 个（可用 ${highPool.length} 个），已使用其他已选词汇补足。`
      );
    }
    if (pickedLow.length < targetLow) {
      warnings.push(
        `低频词（1次）不足 ${targetLow} 个（可用 ${lowPool.length} 个），已使用其他已选词汇补足。`
      );
    }

    selected = [...pickedHigh, ...pickedLow];
    const pickedIds = new Set(selected.map((w) => w.id));

    if (selected.length < desiredCount) {
      const remaining = [...highPool, ...lowPool, ...otherPool].filter((w) => !pickedIds.has(w.id));
      for (const w of remaining) {
        if (selected.length >= desiredCount) break;
        selected.push(w);
        pickedIds.add(w.id);
      }
    }

    if (prefs.sortBy === "random") {
      selected = shuffleArray(selected, rng);
    }
  } else if (isFullBandMix && ratio !== null) {
    // Full-band mix: High (>=5), Medium (2-4), Low (1), Supplement (0)
    const highPool = sortCandidates(
      filtered.filter((w) => w.total_frequency >= 5),
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );
    const medPool = sortCandidates(
      filtered.filter((w) => w.total_frequency >= 2 && w.total_frequency <= 4),
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );
    const lowPool = sortCandidates(
      filtered.filter((w) => w.total_frequency === 1),
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );
    const supPool = sortCandidates(
      filtered.filter((w) => w.total_frequency === 0),
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );

    const targetHigh = Math.round(desiredCount * ratio);
    const rem = desiredCount - targetHigh;
    const targetMed = Math.round(rem * 0.45);
    const targetLow = Math.round(rem * 0.30);
    const targetSup = Math.max(0, rem - targetMed - targetLow);

    selected = [
      ...highPool.slice(0, targetHigh),
      ...medPool.slice(0, targetMed),
      ...lowPool.slice(0, targetLow),
      ...supPool.slice(0, targetSup),
    ];

    const pickedIds = new Set(selected.map((w) => w.id));
    if (selected.length < desiredCount) {
      const extras = [...highPool, ...medPool, ...lowPool, ...supPool].filter((w) => !pickedIds.has(w.id));
      for (const w of extras) {
        if (selected.length >= desiredCount) break;
        selected.push(w);
        pickedIds.add(w.id);
      }
    }
    if (prefs.sortBy === "random") {
      selected = shuffleArray(selected, rng);
    }
  } else {
    const sorted = sortCandidates(
      filtered,
      prefs.sortBy,
      prefs.prioritizeUnmastered,
      examDate,
      now,
      rng
    );
    selected = sorted.slice(0, desiredCount);
  }

  // Final strict deduplication safety check
  const uniqueWords: WordWithUserStat[] = [];
  const seenIds = new Set<number>();
  for (const w of selected) {
    if (!seenIds.has(w.id)) {
      seenIds.add(w.id);
      uniqueWords.push(w);
    }
  }

  const questionTypes = assignQuestionTypes(prefs.mode, uniqueWords.length, rng);

  const breakdown = {
    highFreqCount: uniqueWords.filter((w) => w.total_frequency >= 5).length,
    mediumFreqCount: uniqueWords.filter((w) => w.total_frequency >= 2 && w.total_frequency <= 4).length,
    lowFreqCount: uniqueWords.filter((w) => w.total_frequency === 1).length,
    supplementCount: uniqueWords.filter((w) => w.total_frequency === 0).length,
  };

  return {
    words: uniqueWords,
    questionTypes,
    availableCount,
    warnings,
    breakdown,
  };
}
