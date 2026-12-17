export type WordLevel = "A" | "B" | "C" | "G";

export type FrequencyTier =
  | "ultra_high" // >= 10
  | "high"       // 5-9
  | "medium"     // 2-4
  | "low"        // 1
  | "supplement"; // 0

export type MasteryLevel =
  | "unlearned"
  | "unfamiliar"
  | "learning"
  | "familiar"
  | "mastered";

export type PracticeMode = "zh2en" | "en2zh" | "mixed" | "listen" | "flashcard";

export type QuestionType = "zh2en" | "en2zh" | "listen" | "flashcard";

export type AnswerResult =
  | "pending"
  | "correct"
  | "hinted_correct"
  | "wrong"
  | "unfamiliar";

export type PracticeScope =
  | "all"
  | "ultra_high"
  | "high_freq"
  | "medium_freq"
  | "low_freq"
  | "supplement"
  | "high_low_mix"
  | "full_band_mix"
  | "custom_freq"
  | "level_A"
  | "level_B"
  | "level_C"
  | "level_G"
  | "wrong_words"
  | "favorites"
  | "unfamiliar"
  | "unlearned"
  | "learned_unmastered"
  | "due_review"
  | "custom_ids";

export type PracticeSortBy =
  | "random"
  | "freq_desc"
  | "freq_asc"
  | "alpha_asc"
  | "wrong_desc"
  | "mastery_asc"
  | "smart";

export type MixRatioPreset = "70_30" | "80_20" | "50_50" | "random" | "custom";

export interface WordRecord {
  id: number;
  word: string;
  phonetic: string;
  chinese_pronunciation: string;
  meanings: string;
  accepted_answers: string[];
  spelling_variants: string[];
  part_of_speech: string | null;
  frequency_2021: number;
  frequency_2022: number;
  frequency_2023: number;
  frequency_2024: number;
  frequency_2025: number;
  total_frequency: number;
  year_count: number;
  original_level: WordLevel;
  original_group: string;
  group_number: number;
  group_title: string;
  single_choice_frequency: number;
  reading_frequency: number;
  cloze_frequency: number;
  word_forms: Record<string, number>;
  phrases: string[];
  example_sentence: string | null;
  example_translation: string | null;
  usage_note: string | null;
  audio_url: string | null;
  data_source: Record<string, string>;
}

export interface UserWordStat {
  user_id: string;
  word_id: number;
  total_attempts: number;
  correct_count: number;
  wrong_count: number;
  unfamiliar_count: number;
  hinted_count: number;
  consecutive_correct: number;
  mastery_level: MasteryLevel;
  first_studied_at: string | null;
  last_studied_at: string | null;
  last_wrong_at: string | null;
  last_unfamiliar_at: string | null;
  next_review_at: string | null;
  review_stage: number;
  is_unfamiliar: boolean;
  in_wrong_book: boolean;
  distinct_correct_dates: string[];
  has_en2zh_correct: boolean;
  has_zh2en_correct: boolean;
  recent_results: string[];
}

export interface WordWithUserStat extends WordRecord {
  user_stat?: UserWordStat | null;
  is_favorite?: boolean;
}

export interface PracticePreferences {
  mode: PracticeMode;
  scopes: PracticeScope[];
  count: number;
  sortBy: PracticeSortBy;
  mixRatio: MixRatioPreset;
  customHighPercent?: number;
  customMinFreq?: number;
  customMaxFreq?: number;
  minYearCount?: number;
  customWordIds?: number[];
  autoPlayAudio: boolean;
  showPhonetic: boolean;
  showHomophonic: boolean;
  showFrequency: boolean;
  enableTimer: boolean;
  autoNextOnCorrect: boolean;
  retryWrongAtEnd: boolean;
  prioritizeUnmastered: boolean;
}

export interface PracticeSessionRecord {
  id: string;
  user_id: string;
  title: string;
  mode: PracticeMode;
  settings: PracticePreferences;
  planned_count: number;
  completed_count: number;
  correct_count: number;
  wrong_count: number;
  unfamiliar_count: number;
  hinted_count: number;
  accuracy: number;
  active_duration_seconds: number;
  current_index: number;
  max_streak: number;
  current_streak: number;
  started_at: string;
  finished_at: string | null;
  status: "in_progress" | "paused" | "completed" | "abandoned";
}

export interface PracticeItemRecord {
  id: string;
  session_id: string;
  user_id: string;
  word_id: number;
  question_order: number;
  question_type: QuestionType;
  prompt_snapshot: string;
  user_answer: string | null;
  correct_answer_snapshot: string;
  result: AnswerResult;
  error_type: string | null;
  used_hint: boolean;
  hint_types: string[];
  is_unfamiliar: boolean;
  manual_review_approved: boolean;
  manual_review_note: string | null;
  manual_reviewed_at: string | null;
  retry_correct_count: number;
  response_time_ms: number | null;
  answered_at: string | null;
  word?: WordRecord;
}

export interface ProfileRecord {
  id: string;
  username: string;
  normalized_username: string;
  avatar_url: string | null;
  daily_goal: number;
  exam_date: string | null;
  must_change_password: boolean;
  login_count: number;
  total_site_seconds: number;
  total_practice_seconds: number;
  last_login_at: string | null;
  last_active_at: string | null;
  created_at: string;
  role?: "user" | "admin";
}
