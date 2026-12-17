import type { WordRecord } from "../types";

export type DiffOp = "equal" | "wrong" | "missing" | "extra";

export interface SpellingDiffSegment {
  char: string;
  op: DiffOp;
}

export interface GradeResult {
  isCorrect: boolean;
  errorType:
    | null
    | "empty"
    | "spelling_error"
    | "reasonable_synonym"
    | "meaning_mismatch"
    | "negation_mismatch";
  feedbackMessage: string;
  similarityScore?: number;
  spellingDiff?: SpellingDiffSegment[];
  canRequestReview: boolean;
  matchedVariant?: string;
}

const NEGATION_TOKENS = ["不", "没", "没有", "无", "非", "未", "别", "勿", "并非", "不再", "几乎不", "毫不", "决不"];

function normalizeEnglish(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\s+/g, " ");
}

function normalizeChinese(raw: string): string {
  return raw
    .trim()
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[，,。.;；、!！?？:：~～…·\s'"“”‘’]/g, "")
    .toLowerCase();
}

function hasNegation(text: string): boolean {
  return NEGATION_TOKENS.some((t) => text.includes(t));
}

function stripSafeChineseSuffix(text: string): string {
  if (text.length >= 3 && (text.endsWith("的") || text.endsWith("地"))) {
    return text.slice(0, -1);
  }
  if (text.length === 2 && (text.endsWith("的") || text.endsWith("地"))) {
    const stem = text.slice(0, 1);
    if (!NEGATION_TOKENS.includes(stem)) {
      return stem;
    }
  }
  return text;
}

/**
 * Levenshtein distance for similarity feedback (NEVER used to auto-pass wrong spelling).
 */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

/**
 * Character-level alignment between user input and target word.
 * Highlights: equal, wrong (substitution), missing (omitted from target), extra (inserted by user).
 */
export function computeSpellingDiff(userInput: string, target: string): SpellingDiffSegment[] {
  const a = normalizeEnglish(userInput);
  const b = normalizeEnglish(target);
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  const segments: SpellingDiffSegment[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      segments.push({ char: b[j - 1], op: "equal" });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      segments.push({ char: `${a[i - 1]}→${b[j - 1]}`, op: "wrong" });
      i--;
      j--;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      segments.push({ char: b[j - 1], op: "missing" });
      j--;
    } else {
      segments.push({ char: a[i - 1], op: "extra" });
      i--;
    }
  }

  return segments.reverse();
}

/**
 * Evaluate English input against target word (zh2en or listen).
 * Optional `corpusSynonyms`: English words in the corpus that share a Chinese meaning with the target.
 */
export function gradeEnglishAnswer(
  userInput: string,
  targetWord: Pick<WordRecord, "word" | "spelling_variants" | "meanings">,
  corpusSynonyms?: string[]
): GradeResult {
  const input = normalizeEnglish(userInput);
  if (!input) {
    return {
      isCorrect: false,
      errorType: "empty",
      feedbackMessage: "请输入英文单词，若不会可直接点击「不熟」。",
      canRequestReview: false,
    };
  }

  const target = normalizeEnglish(targetWord.word);
  if (input === target) {
    return {
      isCorrect: true,
      errorType: null,
      feedbackMessage: "拼写完全正确",
      similarityScore: 100,
      canRequestReview: false,
    };
  }

  // Explicitly registered UK/US spelling variants
  const variants = (targetWord.spelling_variants || []).map(normalizeEnglish);
  if (variants.includes(input)) {
    return {
      isCorrect: true,
      errorType: null,
      feedbackMessage: `拼写正确（已识别英美拼写变体，词库标准词形：${targetWord.word}）`,
      similarityScore: 100,
      canRequestReview: false,
      matchedVariant: input,
    };
  }

  // Check if user typed a reasonable English synonym from the corpus with overlapping Chinese meaning
  if (corpusSynonyms && corpusSynonyms.map(normalizeEnglish).includes(input)) {
    return {
      isCorrect: false,
      errorType: "reasonable_synonym",
      feedbackMessage: `表达合理，但本题目标词为 ${targetWord.word}`,
      spellingDiff: computeSpellingDiff(input, target),
      canRequestReview: true,
    };
  }

  const dist = levenshteinDistance(input, target);
  const maxLen = Math.max(input.length, target.length, 1);
  const similarity = Math.max(0, Math.round(((maxLen - dist) / maxLen) * 100));
  const diff = computeSpellingDiff(input, target);

  let msg = `拼写有误，正确答案是 ${targetWord.word}`;
  if (similarity >= 75) {
    msg = `非常接近（相似度 ${similarity}%），请注意标红的拼错、漏写或多写字母`;
  }

  return {
    isCorrect: false,
    errorType: "spelling_error",
    feedbackMessage: msg,
    similarityScore: similarity,
    spellingDiff: diff,
    canRequestReview: false,
  };
}

/**
 * Build candidate accepted Chinese meanings set for a word.
 */
export function extractAcceptedChineseCandidates(
  targetWord: Pick<WordRecord, "meanings" | "accepted_answers">
): string[] {
  const rawList: string[] = [];
  if (Array.isArray(targetWord.accepted_answers)) {
    rawList.push(...targetWord.accepted_answers);
  }
  if (targetWord.meanings) {
    rawList.push(targetWord.meanings);
    rawList.push(...targetWord.meanings.split(/[，,；;、/]/));
  }

  const set = new Set<string>();
  for (const item of rawList) {
    const clean = normalizeChinese(item);
    if (!clean) continue;
    set.add(clean);
    const stripped = stripSafeChineseSuffix(clean);
    if (stripped) set.add(stripped);
  }
  return Array.from(set);
}

/**
 * Evaluate Chinese meaning input against target word (en2zh).
 * Strictly guards against negation inversion ("提高" vs "不提高") and overly loose substring matching.
 */
export function gradeChineseAnswer(
  userInput: string,
  targetWord: Pick<WordRecord, "word" | "meanings" | "accepted_answers">
): GradeResult {
  const rawTrimmed = userInput.trim();
  if (!rawTrimmed) {
    return {
      isCorrect: false,
      errorType: "empty",
      feedbackMessage: "请输入中文释义，若不会可直接点击「不熟」。",
      canRequestReview: false,
    };
  }

  // Support user typing multiple meanings separated by punctuation: if ANY valid segment matches and none contradicts
  const userSegments = rawTrimmed
    .split(/[，,；;、/\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const candidates = extractAcceptedChineseCandidates(targetWord);

  // Negation consistency check on full input and segments
  const anyCandidateHasNegation = candidates.some(hasNegation);
  const userHasNegation = hasNegation(rawTrimmed);

  // If user wrote a negation ("不提高") when none of the valid meanings are negative ("提高") -> reject!
  if (userHasNegation && !anyCandidateHasNegation) {
    return {
      isCorrect: false,
      errorType: "negation_mismatch",
      feedbackMessage: `含义相反或包含否定词，参考释义：${targetWord.meanings}`,
      canRequestReview: true,
    };
  }

  const normalizedInputs = [normalizeChinese(rawTrimmed), ...userSegments.map(normalizeChinese)].filter(Boolean);

  for (const uNorm of normalizedInputs) {
    const uStripped = stripSafeChineseSuffix(uNorm);
    const uNeg = hasNegation(uNorm);

    for (const cand of candidates) {
      const cNeg = hasNegation(cand);
      // Never allow opposite polarity match
      if (uNeg !== cNeg) continue;

      if (uNorm === cand || uStripped === cand || uStripped === stripSafeChineseSuffix(cand)) {
        return {
          isCorrect: true,
          errorType: null,
          feedbackMessage: "释义正确",
          canRequestReview: false,
        };
      }

      // Safe prefix/suffix expansion ONLY for multi-character non-negated Chinese phrases
      // e.g., standard "有重大影响的", user "有重大影响" -> already handled by stripSafeChineseSuffix
      // e.g., standard "在下方画线", user "画线" (if >=2 chars and >=50% overlap and same polarity)
      if (
        !uNeg &&
        !cNeg &&
        uStripped.length >= 2 &&
        cand.length >= 2 &&
        ((cand.includes(uStripped) && uStripped.length / cand.length >= 0.5) ||
          (uStripped.includes(cand) && cand.length / uStripped.length >= 0.65))
      ) {
        return {
          isCorrect: true,
          errorType: null,
          feedbackMessage: "释义准确",
          canRequestReview: false,
        };
      }
    }
  }

  return {
    isCorrect: false,
    errorType: "meaning_mismatch",
    feedbackMessage: `与词库核心释义不匹配，参考释义：${targetWord.meanings}`,
    canRequestReview: true,
  };
}
