import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { validateCorpus } from "@/lib/corpus/validate";
import type { WordRecord } from "@/lib/types";

describe("3000-word Jiangxi Zhuanshengben Corpus Validation", () => {
  const dataPath = path.resolve(process.cwd(), "data/words-3000.json");
  const words: WordRecord[] = JSON.parse(fs.readFileSync(dataPath, "utf-8"));

  it("passes all integrity checks (3000 unique words, exact level counts, consistent frequencies)", () => {
    const report = validateCorpus(words);
    expect(report.valid).toBe(true);
    expect(report.totalCount).toBe(3000);
    expect(report.duplicateCount).toBe(0);
    expect(report.levelCounts).toEqual({ A: 300, B: 975, C: 1500, G: 225 });
    expect(report.yearSumMismatches).toBe(0);
    expect(report.sectionSumMismatches).toBe(0);
    expect(report.wordFormsSumMismatches).toBe(0);
    expect(report.missingPhoneticCount).toBe(0);
    expect(report.missingMeaningCount).toBe(0);
    expect(report.missingHomophonicCount).toBe(0);
    expect(report.negativeFrequencyCount).toBe(0);
  });

  it("preserves exact 120 groups of 25 words each", () => {
    const groupCounts = new Map<string, number>();
    for (const w of words) {
      groupCounts.set(w.original_group, (groupCounts.get(w.original_group) || 0) + 1);
    }
    expect(groupCounts.size).toBe(120);
    for (const count of groupCounts.values()) {
      expect(count).toBe(25);
    }
  });

  it("matches ground-truth frequency data for key words from source HTML/DOCX", () => {
    const take = words.find((w) => w.word === "take");
    expect(take).toBeDefined();
    expect(take!.total_frequency).toBe(28);
    expect(take!.year_count).toBe(5);
    expect([
      take!.frequency_2021,
      take!.frequency_2022,
      take!.frequency_2023,
      take!.frequency_2024,
      take!.frequency_2025,
    ]).toEqual([2, 6, 7, 9, 4]);
    expect(take!.word_forms).toHaveProperty("took", 3);

    const env = words.find((w) => w.word === "environment");
    expect(env).toBeDefined();
    expect(env!.original_level).toBe("A");
    expect(env!.meanings).toBe("环境");
    expect(env!.phonetic).toBeTruthy();
    expect(env!.chinese_pronunciation).toBeTruthy();
  });
});
