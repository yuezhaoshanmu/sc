import { EXPECTED_LEVEL_COUNTS, EXPECTED_TOTAL_WORDS } from "../constants";
import type { WordLevel, WordRecord } from "../types";

export interface CorpusValidationReport {
  valid: boolean;
  totalCount: number;
  duplicateCount: number;
  levelCounts: Record<WordLevel, number>;
  yearSumMismatches: number;
  sectionSumMismatches: number;
  wordFormsSumMismatches: number;
  missingPhoneticCount: number;
  missingMeaningCount: number;
  missingHomophonicCount: number;
  negativeFrequencyCount: number;
  errors: string[];
}

export function validateCorpus(words: WordRecord[]): CorpusValidationReport {
  const errors: string[] = [];
  const seen = new Set<string>();
  const levelCounts: Record<WordLevel, number> = { A: 0, B: 0, C: 0, G: 0 };

  let duplicateCount = 0;
  let yearSumMismatches = 0;
  let sectionSumMismatches = 0;
  let wordFormsSumMismatches = 0;
  let missingPhoneticCount = 0;
  let missingMeaningCount = 0;
  let missingHomophonicCount = 0;
  let negativeFrequencyCount = 0;

  for (const w of words) {
    const key = w.word.trim().toLowerCase();
    if (seen.has(key)) {
      duplicateCount++;
      errors.push(`Duplicate word: ${w.word}`);
    }
    seen.add(key);

    if (w.original_level in levelCounts) {
      levelCounts[w.original_level]++;
    } else {
      errors.push(`Invalid level for ${w.word}: ${String(w.original_level)}`);
    }

    const years = [
      w.frequency_2021,
      w.frequency_2022,
      w.frequency_2023,
      w.frequency_2024,
      w.frequency_2025,
    ];
    const sections = [
      w.single_choice_frequency,
      w.reading_frequency,
      w.cloze_frequency,
    ];

    if ([...years, ...sections, w.total_frequency, w.year_count].some((v) => v < 0)) {
      negativeFrequencyCount++;
      errors.push(`Negative frequency for ${w.word}`);
    }

    const ySum = years.reduce((a, b) => a + b, 0);
    if (ySum !== w.total_frequency) {
      yearSumMismatches++;
      errors.push(`Year sum mismatch for ${w.word}: ${ySum} !== ${w.total_frequency}`);
    }

    const sSum = sections.reduce((a, b) => a + b, 0);
    if (sSum !== w.total_frequency) {
      sectionSumMismatches++;
      errors.push(`Section sum mismatch for ${w.word}: ${sSum} !== ${w.total_frequency}`);
    }

    const fSum = Object.values(w.word_forms || {}).reduce((a, b) => a + b, 0);
    if (fSum !== w.total_frequency) {
      wordFormsSumMismatches++;
      errors.push(`Word forms sum mismatch for ${w.word}: ${fSum} !== ${w.total_frequency}`);
    }

    if (!w.phonetic?.trim()) missingPhoneticCount++;
    if (!w.meanings?.trim()) missingMeaningCount++;
    if (!w.chinese_pronunciation?.trim()) missingHomophonicCount++;
  }

  if (words.length !== EXPECTED_TOTAL_WORDS) {
    errors.push(`Expected ${EXPECTED_TOTAL_WORDS} words, got ${words.length}`);
  }

  for (const lvl of ["A", "B", "C", "G"] as WordLevel[]) {
    if (levelCounts[lvl] !== EXPECTED_LEVEL_COUNTS[lvl]) {
      errors.push(
        `Level ${lvl} count mismatch: expected ${EXPECTED_LEVEL_COUNTS[lvl]}, got ${levelCounts[lvl]}`
      );
    }
  }

  return {
    valid:
      errors.length === 0 &&
      missingPhoneticCount === 0 &&
      missingMeaningCount === 0 &&
      missingHomophonicCount === 0,
    totalCount: words.length,
    duplicateCount,
    levelCounts,
    yearSumMismatches,
    sectionSumMismatches,
    wordFormsSumMismatches,
    missingPhoneticCount,
    missingMeaningCount,
    missingHomophonicCount,
    negativeFrequencyCount,
    errors: errors.slice(0, 50),
  };
}
