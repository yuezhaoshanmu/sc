import { SRS_INTERVAL_MINUTES } from "../constants";
import { getBeijingDateKey, getDaysUntilExam } from "../time";
import type { AnswerResult, MasteryLevel, QuestionType, UserWordStat, WordRecord } from "../types";

export interface SrsUpdateInput {
  prev: UserWordStat | null;
  result: Exclude<AnswerResult, "pending">;
  questionType: QuestionType;
  now?: Date;
  masteryRules?: {
    minDistinctDays: number;
    minRecentIndependent: number;
    requireBothDirections: boolean;
  };
}

export interface SrsUpdateOutput {
  reviewStage: number;
  nextReviewAt: string;
  masteryLevel: MasteryLevel;
  consecutiveCorrect: number;
  distinctCorrectDates: string[];
  hasEn2ZhCorrect: boolean;
  hasZh2EnCorrect: boolean;
  recentResults: string[];
  isUnfamiliar: boolean;
  inWrongBook: boolean;
}

const DEFAULT_RULES = {
  minDistinctDays: 3,
  minRecentIndependent: 3,
  requireBothDirections: true,
};

/**
 * Pure TypeScript mirror of our PostgreSQL spaced repetition & mastery engine.
 * Used for unit tests, client previews, and deterministic validation.
 */
export function computeSrsUpdate(input: SrsUpdateInput): SrsUpdateOutput {
  const now = input.now ?? new Date();
  const rules = input.masteryRules ?? DEFAULT_RULES;
  const prev = input.prev;
  const isIndependentCorrect = input.result === "correct";
  const bjDate = getBeijingDateKey(now);

  const recentResults = [...(prev?.recent_results ?? []), input.result].slice(-rules.minRecentIndependent);
  const distinctCorrectDates = [...(prev?.distinct_correct_dates ?? [])];
  let hasEn2Zh = prev?.has_en2zh_correct ?? false;
  let hasZh2En = prev?.has_zh2en_correct ?? false;

  let reviewStage = prev?.review_stage ?? 0;
  let consecutiveCorrect = prev?.consecutive_correct ?? 0;

  if (isIndependentCorrect) {
    if (!distinctCorrectDates.includes(bjDate)) {
      distinctCorrectDates.push(bjDate);
    }
    if (input.questionType === "en2zh") hasEn2Zh = true;
    if (input.questionType === "zh2en" || input.questionType === "listen") hasZh2En = true;
    reviewStage = Math.min(reviewStage + 1, SRS_INTERVAL_MINUTES.length);
    consecutiveCorrect += 1;
  } else if (input.result === "hinted_correct") {
    reviewStage = Math.max(reviewStage, 1);
    consecutiveCorrect = 0;
  } else {
    // wrong or unfamiliar -> shorten interval back to stage 1 (10 minutes)
    reviewStage = 1;
    consecutiveCorrect = 0;
  }

  const intervalMinutes = SRS_INTERVAL_MINUTES[Math.max(0, Math.min(reviewStage - 1, SRS_INTERVAL_MINUTES.length - 1))];
  const nextReviewAt = new Date(now.getTime() + intervalMinutes * 60_000).toISOString();

  let masteryLevel: MasteryLevel;
  const allRecentCorrect =
    recentResults.length >= rules.minRecentIndependent &&
    recentResults.every((r) => r === "correct");
  const directionSatisfied = !rules.requireBothDirections || (hasEn2Zh && hasZh2En);

  if (input.result === "unfamiliar") {
    masteryLevel = "unfamiliar";
  } else if (
    distinctCorrectDates.length >= rules.minDistinctDays &&
    allRecentCorrect &&
    directionSatisfied
  ) {
    masteryLevel = "mastered";
  } else if (isIndependentCorrect && consecutiveCorrect >= 2) {
    masteryLevel = "familiar";
  } else {
    masteryLevel = "learning";
  }

  const isUnfamiliar =
    input.result === "unfamiliar"
      ? true
      : masteryLevel === "mastered"
      ? false
      : prev?.is_unfamiliar ?? false;

  const inWrongBook =
    input.result === "wrong" ? true : prev?.in_wrong_book ?? false;

  return {
    reviewStage,
    nextReviewAt,
    masteryLevel,
    consecutiveCorrect,
    distinctCorrectDates,
    hasEn2ZhCorrect: hasEn2Zh,
    hasZh2EnCorrect: hasZh2En,
    recentResults,
    isUnfamiliar,
    inWrongBook,
  };
}

/**
 * Smart recommendation priority score (higher = study sooner).
 * Considers: exam frequency, year_count, user wrong_count, unfamiliar_count,
 * overdue review urgency, mastery status, and exam countdown urgency.
 */
export function computeSmartPriorityScore(
  word: WordRecord,
  stat: UserWordStat | null | undefined,
  examDate: string | null | undefined,
  now: Date = new Date()
): number {
  let score = 0;

  // 1. Exam frequency & cross-year stability
  score += Math.min(word.total_frequency, 35) * 2.2;
  score += word.year_count * 7;
  if (word.original_level === "A") score += 16;
  else if (word.original_level === "B") score += 8;

  // 2. Exam urgency multiplier (tighter countdown prioritizes high-freq & error words)
  const daysLeft = getDaysUntilExam(examDate, now);
  const urgencyMultiplier = daysLeft !== null && daysLeft <= 30 ? 1.35 : daysLeft !== null && daysLeft <= 60 ? 1.18 : 1.0;

  if (!stat || stat.mastery_level === "unlearned") {
    score += 18 * urgencyMultiplier;
    return Math.round(score * 100) / 100;
  }

  // 3. Historical errors & unfamiliarity
  score += stat.wrong_count * 14 * urgencyMultiplier;
  score += stat.unfamiliar_count * 12 * urgencyMultiplier;
  if (stat.is_unfamiliar) score += 20;

  // 4. Review overdue urgency
  if (stat.next_review_at) {
    const overdueHours = (now.getTime() - Date.parse(stat.next_review_at)) / 3_600_000;
    if (overdueHours >= 0) {
      score += 35 + Math.min(overdueHours, 168) * 0.45;
    } else {
      score -= 10;
    }
  }

  // 5. Mastery adjustment
  switch (stat.mastery_level) {
    case "unfamiliar":
      score += 25;
      break;
    case "learning":
      score += 12;
      break;
    case "familiar":
      score -= 10;
      break;
    case "mastered":
      score -= 60;
      break;
  }

  return Math.round(score * 100) / 100;
}
