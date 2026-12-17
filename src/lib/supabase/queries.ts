import { createAdminSupabaseClient } from "./admin";
import type { UserWordStat, WordLevel, WordRecord, WordWithUserStat } from "../types";

export const CORPUS_VERSION = "v1-3000";

const WORD_COLUMNS =
  "id, word, phonetic, chinese_pronunciation, meanings, accepted_answers, spelling_variants, part_of_speech, frequency_2021, frequency_2022, frequency_2023, frequency_2024, frequency_2025, total_frequency, year_count, original_level, original_group, group_number, group_title, single_choice_frequency, reading_frequency, cloze_frequency, word_forms, phrases, example_sentence, example_translation, usage_note, audio_url, data_source";

const USER_WORD_STAT_COLUMNS =
  "user_id, word_id, total_attempts, correct_count, wrong_count, unfamiliar_count, hinted_count, consecutive_correct, mastery_level, first_studied_at, last_studied_at, last_wrong_at, last_unfamiliar_at, next_review_at, review_stage, is_unfamiliar, in_wrong_book, distinct_correct_dates, has_en2zh_correct, has_zh2en_correct, recent_results";

export interface CompactCorpusWord {
  id: number;
  w: string; // word
  p: string; // phonetic
  zh: string; // chinese_pronunciation
  m: string; // meanings
  f: number; // total_frequency
  y: number; // year_count
  l: WordLevel; // original_level
  g: string; // original_group
  gn: number; // group_number
  f21: number;
  f22: number;
  f23: number;
  f24: number;
  f25: number;
  fk: string[]; // word_forms keys for instant inflection search
  r: number; // global frequency rank
}

export interface CorpusBundle {
  version: string;
  words: WordRecord[];
  byId: Map<number, WordRecord>;
  byLower: Map<string, WordRecord>;
  rankById: Map<number, number>;
  synonymsByToken: Map<string, string[]>;
  levelTotals: Record<WordLevel, number>;
  highFreqTotal: number;
  compact: CompactCorpusWord[];
  expiresAt: number;
}

const g = globalThis as unknown as {
  __lexiCorpusBundle?: CorpusBundle | null;
  __lexiCorpusPromise?: Promise<CorpusBundle> | null;
};

function buildCorpusBundle(rows: WordRecord[]): CorpusBundle {
  const byId = new Map<number, WordRecord>();
  const byLower = new Map<string, WordRecord>();
  const synonymsByToken = new Map<string, string[]>();
  const levelTotals: Record<WordLevel, number> = { A: 0, B: 0, C: 0, G: 0 };
  let highFreqTotal = 0;

  for (const w of rows) {
    byId.set(w.id, w);
    byLower.set(w.word.toLowerCase(), w);
    levelTotals[w.original_level] = (levelTotals[w.original_level] || 0) + 1;
    if (w.total_frequency >= 5) highFreqTotal++;

    const tokens = w.meanings
      .split(/[，,；;、/]/)
      .map((s) => s.replace(/[（(][^）)]*[）)]/g, "").trim())
      .filter((s) => s.length >= 2);
    for (const t of tokens) {
      let arr = synonymsByToken.get(t);
      if (!arr) {
        arr = [];
        synonymsByToken.set(t, arr);
      }
      arr.push(w.word);
    }
  }

  // Global frequency rank: total_frequency DESC, year_count DESC, word ASC
  const ranked = [...rows].sort(
    (a, b) =>
      b.total_frequency - a.total_frequency ||
      b.year_count - a.year_count ||
      a.word.localeCompare(b.word)
  );
  const rankById = new Map<number, number>();
  ranked.forEach((w, idx) => rankById.set(w.id, idx + 1));

  const compact: CompactCorpusWord[] = ranked.map((w, idx) => ({
    id: w.id,
    w: w.word,
    p: w.phonetic,
    zh: w.chinese_pronunciation,
    m: w.meanings,
    f: w.total_frequency,
    y: w.year_count,
    l: w.original_level,
    g: w.original_group,
    gn: w.group_number,
    f21: w.frequency_2021,
    f22: w.frequency_2022,
    f23: w.frequency_2023,
    f24: w.frequency_2024,
    f25: w.frequency_2025,
    fk: Object.keys(w.word_forms || {}),
    r: idx + 1,
  }));

  return {
    version: CORPUS_VERSION,
    words: rows,
    byId,
    byLower,
    rankById,
    synonymsByToken,
    levelTotals,
    highFreqTotal,
    compact,
    expiresAt: Date.now() + 60 * 60_000, // 1 hour server-side cache for static 3000-word exam corpus
  };
}

/**
 * Loads all 3,000 exam words in PARALLEL (3 × 1000 batches in 1 round-trip instead of 4 serial RTTs!),
 * persists across dev HMR on `globalThis`, and deduplicates concurrent cold-start fetches.
 */
export async function getCorpusBundle(forceRefresh = false): Promise<CorpusBundle> {
  if (!forceRefresh && g.__lexiCorpusBundle && g.__lexiCorpusBundle.expiresAt > Date.now()) {
    return g.__lexiCorpusBundle;
  }

  if (!forceRefresh && g.__lexiCorpusPromise) {
    return g.__lexiCorpusPromise;
  }

  const loadPromise = (async () => {
    const admin = createAdminSupabaseClient();
    const [b1, b2, b3] = await Promise.all([
      admin.from("words").select(WORD_COLUMNS).order("id", { ascending: true }).range(0, 999),
      admin.from("words").select(WORD_COLUMNS).order("id", { ascending: true }).range(1000, 1999),
      admin.from("words").select(WORD_COLUMNS).order("id", { ascending: true }).range(2000, 2999),
    ]);

    for (const res of [b1, b2, b3]) {
      if (res.error) {
        throw new Error(`读取词库失败: ${res.error.message}`);
      }
    }

    const rows = [
      ...((b1.data || []) as unknown as WordRecord[]),
      ...((b2.data || []) as unknown as WordRecord[]),
      ...((b3.data || []) as unknown as WordRecord[]),
    ];

    const bundle = buildCorpusBundle(rows);
    if (rows.length > 0) {
      g.__lexiCorpusBundle = bundle;
    }
    return bundle;
  })().finally(() => {
    g.__lexiCorpusPromise = null;
  });

  g.__lexiCorpusPromise = loadPromise;
  return loadPromise;
}

export async function fetchAllWordsFromDb(forceRefresh = false): Promise<WordRecord[]> {
  const bundle = await getCorpusBundle(forceRefresh);
  return bundle.words;
}

/**
 * Fetch user's word stats efficiently:
 * Most users have < 1000 studied words, so a single range(0, 999) finishes in 1 RTT;
 * only if exactly 1000 rows return do we fetch remaining batches in parallel.
 */
export async function fetchUserWordStatsMap(userId: string): Promise<Map<number, UserWordStat>> {
  const admin = createAdminSupabaseClient();
  const map = new Map<number, UserWordStat>();

  const { data: first, error } = await admin
    .from("user_word_stats")
    .select(USER_WORD_STAT_COLUMNS)
    .eq("user_id", userId)
    .range(0, 999);

  if (error) {
    throw new Error(`读取学习进度失败: ${error.message}`);
  }

  const allRows: UserWordStat[] = [...((first || []) as unknown as UserWordStat[])];

  if (allRows.length === 1000) {
    const [b2, b3] = await Promise.all([
      admin
        .from("user_word_stats")
        .select(USER_WORD_STAT_COLUMNS)
        .eq("user_id", userId)
        .range(1000, 1999),
      admin
        .from("user_word_stats")
        .select(USER_WORD_STAT_COLUMNS)
        .eq("user_id", userId)
        .range(2000, 2999),
    ]);
    if (b2.data) allRows.push(...(b2.data as unknown as UserWordStat[]));
    if (b3.data) allRows.push(...(b3.data as unknown as UserWordStat[]));
  }

  for (const row of allRows) {
    map.set(row.word_id, row);
  }

  return map;
}

/**
 * Targeted query: only words with wrong_count > 0 (uses idx_uws_user_wrong_book_rank).
 */
export async function fetchUserWrongStats(userId: string): Promise<UserWordStat[]> {
  const admin = createAdminSupabaseClient();
  const { data, error } = await admin
    .from("user_word_stats")
    .select(USER_WORD_STAT_COLUMNS)
    .eq("user_id", userId)
    .gt("wrong_count", 0)
    .order("wrong_count", { ascending: false })
    .limit(1000);

  if (error) throw new Error(`读取错词统计失败: ${error.message}`);
  return (data || []) as unknown as UserWordStat[];
}

/**
 * Targeted query: only unfamiliar words (active or historical).
 */
export async function fetchUserUnfamiliarStats(
  userId: string,
  tab: "active" | "history"
): Promise<UserWordStat[]> {
  const admin = createAdminSupabaseClient();
  let query = admin
    .from("user_word_stats")
    .select(USER_WORD_STAT_COLUMNS)
    .eq("user_id", userId);

  if (tab === "history") {
    query = query.gt("unfamiliar_count", 0);
  } else {
    query = query.eq("is_unfamiliar", true);
  }

  const { data, error } = await query.limit(1000);
  if (error) throw new Error(`读取不熟词汇失败: ${error.message}`);
  return (data || []) as unknown as UserWordStat[];
}

export async function fetchUserFavoriteIds(userId: string): Promise<Set<number>> {
  const admin = createAdminSupabaseClient();
  const set = new Set<number>();

  const { data: first, error } = await admin
    .from("favorites")
    .select("word_id")
    .eq("user_id", userId)
    .range(0, 999);

  if (error) throw new Error(`读取收藏失败: ${error.message}`);
  for (const row of first || []) set.add(row.word_id);

  if ((first || []).length === 1000) {
    const [b2, b3] = await Promise.all([
      admin.from("favorites").select("word_id").eq("user_id", userId).range(1000, 1999),
      admin.from("favorites").select("word_id").eq("user_id", userId).range(2000, 2999),
    ]);
    for (const row of b2.data || []) set.add(row.word_id);
    for (const row of b3.data || []) set.add(row.word_id);
  }

  return set;
}

export async function fetchWordsWithUserState(userId: string): Promise<WordWithUserStat[]> {
  const [bundle, statsMap, favSet] = await Promise.all([
    getCorpusBundle(),
    fetchUserWordStatsMap(userId),
    fetchUserFavoriteIds(userId),
  ]);

  return bundle.words.map((w) => ({
    ...w,
    user_stat: statsMap.get(w.id) ?? null,
    is_favorite: favSet.has(w.id),
  }));
}

/**
 * O(1) lookup of English corpus synonyms sharing a Chinese meaning token with `target`.
 */
export function findCorpusSynonymsFast(target: WordRecord, bundle: CorpusBundle): string[] {
  const targetTokens = target.meanings
    .split(/[，,；;、/]/)
    .map((s) => s.replace(/[（(][^）)]*[）)]/g, "").trim())
    .filter((s) => s.length >= 2);
  if (targetTokens.length === 0) return [];

  const set = new Set<string>();
  for (const t of targetTokens) {
    const matches = bundle.synonymsByToken.get(t);
    if (!matches) continue;
    for (const w of matches) {
      if (w !== target.word) set.add(w);
    }
  }
  return Array.from(set);
}

/**
 * Legacy helper retained for backward compatibility.
 */
export function findCorpusSynonymsForWord(target: WordRecord, allWords: WordRecord[]): string[] {
  if (g.__lexiCorpusBundle && g.__lexiCorpusBundle.words === allWords) {
    return findCorpusSynonymsFast(target, g.__lexiCorpusBundle);
  }
  const targetTokens = new Set(
    target.meanings
      .split(/[，,；;、/]/)
      .map((s) => s.replace(/[（(][^）)]*[）)]/g, "").trim())
      .filter((s) => s.length >= 2)
  );
  if (targetTokens.size === 0) return [];

  const synonyms: string[] = [];
  for (const w of allWords) {
    if (w.id === target.id) continue;
    const tokens = w.meanings
      .split(/[，,；;、/]/)
      .map((s) => s.replace(/[（(][^）)]*[）)]/g, "").trim());
    if (tokens.some((t) => targetTokens.has(t))) {
      synonyms.push(w.word);
    }
  }
  return synonyms;
}
