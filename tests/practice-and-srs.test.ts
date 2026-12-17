import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { generatePracticePlan } from "@/lib/practice/generator";
import { computeSrsUpdate } from "@/lib/practice/srs";
import { DEFAULT_PRACTICE_PREFERENCES } from "@/lib/constants";
import type { WordWithUserStat } from "@/lib/types";

describe("Practice Plan Generator & Spaced Repetition Engine", () => {
  const words: WordWithUserStat[] = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "data/words-3000.json"), "utf-8")
  );

  it("separates high-freq (>=5) and low-freq (1) practice cleanly without duplicates", () => {
    const highPlan = generatePracticePlan(words, {
      ...DEFAULT_PRACTICE_PREFERENCES,
      scopes: ["ultra_high", "high_freq"],
      count: 50,
    });
    expect(highPlan.words.length).toBe(50);
    expect(new Set(highPlan.words.map((w) => w.id)).size).toBe(50);
    expect(highPlan.words.every((w) => w.total_frequency >= 5)).toBe(true);

    const lowPlan = generatePracticePlan(words, {
      ...DEFAULT_PRACTICE_PREFERENCES,
      scopes: ["low_freq"],
      count: 40,
    });
    expect(lowPlan.words.length).toBe(40);
    expect(lowPlan.words.every((w) => w.total_frequency === 1)).toBe(true);
  });

  it("enforces 70/30 and 80/20 high/low mix ratios accurately", () => {
    const plan70 = generatePracticePlan(words, {
      ...DEFAULT_PRACTICE_PREFERENCES,
      scopes: ["high_low_mix"],
      mixRatio: "70_30",
      count: 50,
    });
    expect(plan70.words.length).toBe(50);
    expect(plan70.breakdown.highFreqCount).toBe(35);
    expect(plan70.breakdown.lowFreqCount).toBe(15);

    const plan80 = generatePracticePlan(words, {
      ...DEFAULT_PRACTICE_PREFERENCES,
      scopes: ["high_low_mix"],
      mixRatio: "80_20",
      count: 25,
    });
    expect(plan80.words.length).toBe(25);
    expect(plan80.breakdown.highFreqCount).toBe(20);
    expect(plan80.breakdown.lowFreqCount).toBe(5);
  });

  it("balances mixed mode (zh2en / en2zh) to 50/50 (differing by at most 1 for odd count)", () => {
    const evenPlan = generatePracticePlan(words, {
      ...DEFAULT_PRACTICE_PREFERENCES,
      mode: "mixed",
      scopes: ["all"],
      count: 20,
    });
    const zhEven = evenPlan.questionTypes.filter((t) => t === "zh2en").length;
    const enEven = evenPlan.questionTypes.filter((t) => t === "en2zh").length;
    expect(zhEven).toBe(10);
    expect(enEven).toBe(10);

    const oddPlan = generatePracticePlan(words, {
      ...DEFAULT_PRACTICE_PREFERENCES,
      mode: "mixed",
      scopes: ["all"],
      count: 25,
    });
    const zhOdd = oddPlan.questionTypes.filter((t) => t === "zh2en").length;
    const enOdd = oddPlan.questionTypes.filter((t) => t === "en2zh").length;
    expect(Math.abs(zhOdd - enOdd)).toBe(1);
  });

  it("enforces SRS intervals and requires 3 distinct Beijing dates + both directions for mastery", () => {
    const day1 = new Date("2026-12-10T02:00:00Z"); // 2026-12-10 10:00 Beijing
    const day2 = new Date("2026-12-11T02:00:00Z"); // 2026-12-11 10:00 Beijing
    const day3 = new Date("2026-12-12T02:00:00Z"); // 2026-12-12 10:00 Beijing

    // 1st correct on Day 1 (zh2en) -> stage 1 (10 minutes), learning
    const r1 = computeSrsUpdate({ prev: null, result: "correct", questionType: "zh2en", now: day1 });
    expect(r1.reviewStage).toBe(1);
    expect(r1.masteryLevel).toBe("learning");
    expect(Date.parse(r1.nextReviewAt) - day1.getTime()).toBe(10 * 60_000);

    // Same-day 2nd & 3rd correct -> STILL cannot become mastered (only 1 distinct date!)
    const prev1 = {
      user_id: "u1",
      word_id: 1,
      total_attempts: 1,
      correct_count: 1,
      wrong_count: 0,
      unfamiliar_count: 0,
      hinted_count: 0,
      consecutive_correct: r1.consecutiveCorrect,
      mastery_level: r1.masteryLevel,
      first_studied_at: day1.toISOString(),
      last_studied_at: day1.toISOString(),
      last_wrong_at: null,
      last_unfamiliar_at: null,
      next_review_at: r1.nextReviewAt,
      review_stage: r1.reviewStage,
      is_unfamiliar: false,
      in_wrong_book: false,
      distinct_correct_dates: r1.distinctCorrectDates,
      has_en2zh_correct: r1.hasEn2ZhCorrect,
      has_zh2en_correct: r1.hasZh2EnCorrect,
      recent_results: r1.recentResults,
    };

    const rSameDay = computeSrsUpdate({
      prev: prev1,
      result: "correct",
      questionType: "en2zh",
      now: new Date(day1.getTime() + 20 * 60_000),
    });
    expect(rSameDay.masteryLevel).toBe("familiar");
    expect(rSameDay.distinctCorrectDates.length).toBe(1);

    // Day 2 correct (en2zh)
    const r2 = computeSrsUpdate({
      prev: prev1,
      result: "correct",
      questionType: "en2zh",
      now: day2,
    });
    expect(r2.reviewStage).toBe(2);
    expect(Date.parse(r2.nextReviewAt) - day2.getTime()).toBe(24 * 60 * 60_000);
    expect(r2.masteryLevel).toBe("familiar");

    // Day 3 correct (zh2en) -> 3 distinct dates + last 3 correct + both directions -> mastered!
    const r3 = computeSrsUpdate({
      prev: {
        ...prev1,
        review_stage: r2.reviewStage,
        consecutive_correct: r2.consecutiveCorrect,
        distinct_correct_dates: r2.distinctCorrectDates,
        has_en2zh_correct: r2.hasEn2ZhCorrect,
        has_zh2en_correct: r2.hasZh2EnCorrect,
        recent_results: r2.recentResults,
      },
      result: "correct",
      questionType: "zh2en",
      now: day3,
    });
    expect(r3.reviewStage).toBe(3);
    expect(r3.masteryLevel).toBe("mastered");

    // Wrong answer resets review stage to 1 (10 minutes)
    const rWrong = computeSrsUpdate({
      prev: {
        ...prev1,
        review_stage: 5,
        consecutive_correct: 5,
        distinct_correct_dates: r3.distinctCorrectDates,
        has_en2zh_correct: true,
        has_zh2en_correct: true,
        recent_results: r3.recentResults,
      },
      result: "wrong",
      questionType: "zh2en",
      now: day3,
    });
    expect(rWrong.reviewStage).toBe(1);
    expect(rWrong.consecutiveCorrect).toBe(0);
    expect(rWrong.inWrongBook).toBe(true);
  });
});
