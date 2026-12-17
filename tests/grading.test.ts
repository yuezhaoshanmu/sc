import { describe, expect, it } from "vitest";
import {
  computeSpellingDiff,
  gradeChineseAnswer,
  gradeEnglishAnswer,
} from "@/lib/grading/evaluator";

describe("Answer Grading Engine (English & Chinese)", () => {
  it("grades English answers with case-insensitivity, trim, and UK/US spelling variants", () => {
    const word = {
      word: "organize",
      spelling_variants: ["organise"],
      meanings: "组织",
    };

    expect(gradeEnglishAnswer("  Organize ", word).isCorrect).toBe(true);
    expect(gradeEnglishAnswer("organise", word).isCorrect).toBe(true);
    expect(gradeEnglishAnswer("organise", word).matchedVariant).toBe("organise");
  });

  it("never auto-passes similar-looking wrong English spelling and returns char-level diff", () => {
    const word = {
      word: "environment",
      spelling_variants: [],
      meanings: "环境",
    };

    const res = gradeEnglishAnswer("enviroment", word);
    expect(res.isCorrect).toBe(false);
    expect(res.errorType).toBe("spelling_error");
    expect(res.similarityScore).toBeGreaterThanOrEqual(80);
    expect(res.spellingDiff?.some((s) => s.op === "missing" && s.char === "n")).toBe(true);

    const diff = computeSpellingDiff("envirnoment", "environment");
    expect(diff.length).toBeGreaterThan(0);
  });

  it("detects reasonable corpus synonym and offers review instead of silent pass", () => {
    const word = {
      word: "opportunity",
      spelling_variants: [],
      meanings: "机会",
    };
    const res = gradeEnglishAnswer("chance", word, ["chance"]);
    expect(res.isCorrect).toBe(false);
    expect(res.errorType).toBe("reasonable_synonym");
    expect(res.feedbackMessage).toContain("表达合理");
    expect(res.canRequestReview).toBe(true);
  });

  it("grades Chinese answers flexibly for valid aliases without requiring full string", () => {
    const important = {
      word: "important",
      meanings: "重要的，有重大影响的",
      accepted_answers: ["重要的，有重大影响的", "重要的", "重要", "有重大影响的", "有重大影响"],
    };
    expect(gradeChineseAnswer("重要", important).isCorrect).toBe(true);
    expect(gradeChineseAnswer("重要的", important).isCorrect).toBe(true);
    expect(gradeChineseAnswer("有重大影响的", important).isCorrect).toBe(true);

    const increase = {
      word: "increase",
      meanings: "增加",
      accepted_answers: ["增加", "增长", "增多", "提高"],
    };
    expect(gradeChineseAnswer("增加", increase).isCorrect).toBe(true);
    expect(gradeChineseAnswer("增长", increase).isCorrect).toBe(true);
    expect(gradeChineseAnswer("增多", increase).isCorrect).toBe(true);
  });

  it("strictly rejects negated Chinese answers when meaning is positive (提高 vs 不提高)", () => {
    const improve = {
      word: "improve",
      meanings: "改善，提高",
      accepted_answers: ["改善", "提高", "改进"],
    };
    expect(gradeChineseAnswer("提高", improve).isCorrect).toBe(true);
    const negated = gradeChineseAnswer("不提高", improve);
    expect(negated.isCorrect).toBe(false);
    expect(negated.errorType).toBe("negation_mismatch");
  });
});
