"use client";

import type { PracticePreferences, PracticeScope, WordLevel } from "@/lib/types";

export const CLIENT_CORPUS_VERSION = "v1-3000";

export interface CompactWord {
  id: number;
  w: string;
  p: string;
  zh: string;
  m: string;
  f: number;
  y: number;
  l: WordLevel;
  g: string;
  gn: number;
  f21: number;
  f22: number;
  f23: number;
  f24: number;
  f25: number;
  fk: string[];
  r: number;
}

export interface CompactCorpusPayload {
  version: string;
  total: number;
  levelTotals: Record<WordLevel, number>;
  highFreqTotal: number;
  words: CompactWord[];
}

export interface LiteWordStat {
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

export interface UserWordStateLite {
  userId: string;
  stats: Record<number, LiteWordStat>;
  favoriteIds: number[];
  settings: {
    practice_preferences?: PracticePreferences;
    audio_accent?: "en-US" | "en-GB";
    audio_rate?: number;
    auto_play_audio?: boolean;
    theme?: "light" | "dark" | "system";
    mastery_rules?: {
      minDistinctDays: number;
      minRecentIndependent: number;
      requireBothDirections: boolean;
    };
  };
}

const IDB_NAME = "lexi_static_corpus_db";
const IDB_STORE = "corpus";
const IDB_KEY = "index";

let memCorpus: CompactCorpusPayload | null = null;
let inflightCorpus: Promise<CompactCorpusPayload> | null = null;

function openCorpusDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readCorpusFromIdb(): Promise<CompactCorpusPayload | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return null;
  try {
    const db = await openCorpusDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result as CompactCorpusPayload | undefined;
        resolve(val && val.version === CLIENT_CORPUS_VERSION && val.words?.length === 3000 ? val : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeCorpusToIdb(payload: CompactCorpusPayload): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  try {
    const db = await openCorpusDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Loads the versioned 3,000-word static corpus index:
 * 1. Memory (<0.1ms)
 * 2. IndexedDB (<8ms)
 * 3. GET /api/corpus/index (versioned, long-cached)
 */
export async function getStaticCorpusIndex(): Promise<CompactCorpusPayload> {
  if (memCorpus) return memCorpus;
  if (inflightCorpus) return inflightCorpus;

  inflightCorpus = (async () => {
    const fromIdb = await readCorpusFromIdb();
    if (fromIdb) {
      memCorpus = fromIdb;
      return fromIdb;
    }

    const res = await fetch("/api/corpus/index");
    if (!res.ok) {
      throw new Error("加载静态词库索引失败");
    }
    const payload = (await res.json()) as CompactCorpusPayload;
    memCorpus = payload;
    writeCorpusToIdb(payload);
    return payload;
  })().finally(() => {
    inflightCorpus = null;
  });

  return inflightCorpus;
}

function matchesLiteScope(
  w: CompactWord,
  scope: PracticeScope,
  prefs: PracticePreferences,
  stat: LiteWordStat | undefined,
  favSet: Set<number>,
  nowMs: number
): boolean {
  const mastery = stat?.m ?? "unlearned";
  switch (scope) {
    case "all":
      return true;
    case "ultra_high":
      return w.f >= 10;
    case "high_freq":
      return w.f >= 5 && w.f <= 9;
    case "medium_freq":
      return w.f >= 2 && w.f <= 4;
    case "low_freq":
      return w.f === 1;
    case "supplement":
      return w.f === 0;
    case "high_low_mix":
      return w.f >= 5 || w.f === 1;
    case "full_band_mix":
      return true;
    case "custom_freq": {
      const minF = prefs.customMinFreq ?? 0;
      const maxF = prefs.customMaxFreq ?? 9999;
      return w.f >= minF && w.f <= maxF;
    }
    case "level_A":
      return w.l === "A";
    case "level_B":
      return w.l === "B";
    case "level_C":
      return w.l === "C";
    case "level_G":
      return w.l === "G";
    case "wrong_words":
      return Boolean(stat && (stat.wc > 0 || stat.iw));
    case "favorites":
      return favSet.has(w.id);
    case "unfamiliar":
      return Boolean(stat && stat.iu);
    case "unlearned":
      return !stat || mastery === "unlearned";
    case "learned_unmastered":
      return Boolean(stat && mastery !== "unlearned" && mastery !== "mastered");
    case "due_review":
      return Boolean(stat && stat.nr && Date.parse(stat.nr) <= nowMs);
    case "custom_ids":
      return Boolean(prefs.customWordIds?.includes(w.id));
    default:
      return true;
  }
}

/**
 * Instant (<5ms) local calculation of available words & frequency breakdown!
 * Eliminates the "计算中..." spinner on the Custom Practice page completely.
 */
export function computeLocalPracticeCount(
  words: CompactWord[],
  userState: UserWordStateLite | null,
  prefs: PracticePreferences
): {
  availableCount: number;
  breakdown: {
    highFreq: number;
    mediumFreq: number;
    lowFreq: number;
    supplement: number;
  };
} {
  const scopes = prefs.scopes?.length ? prefs.scopes : (["all"] as PracticeScope[]);
  const minYearCount = prefs.minYearCount ?? 0;
  const stats = userState?.stats || {};
  const favSet = new Set(userState?.favoriteIds || []);
  const customSet = prefs.customWordIds?.length ? new Set(prefs.customWordIds) : null;
  const nowMs = Date.now();

  let availableCount = 0;
  let highFreq = 0;
  let mediumFreq = 0;
  let lowFreq = 0;
  let supplement = 0;

  for (const w of words) {
    if (minYearCount > 0 && w.y < minYearCount) continue;
    let matched = false;
    if (scopes.includes("custom_ids") && customSet) {
      matched = customSet.has(w.id);
    } else {
      const st = stats[w.id];
      for (const s of scopes) {
        if (matchesLiteScope(w, s, prefs, st, favSet, nowMs)) {
          matched = true;
          break;
        }
      }
    }
    if (!matched) continue;
    availableCount++;
    if (w.f >= 5) highFreq++;
    else if (w.f >= 2) mediumFreq++;
    else if (w.f === 1) lowFreq++;
    else supplement++;
  }

  return {
    availableCount,
    breakdown: { highFreq, mediumFreq, lowFreq, supplement },
  };
}
