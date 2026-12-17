import type { MasteryLevel, PracticeMode, PracticePreferences, WordLevel } from "./types";

export const APP_NAME = "拾词";
export const APP_ENGLISH_NAME = "Lexi";
export const APP_SUBTITLE = "江西专升本英语智能背词平台";

export const RESERVED_USERNAMES = new Set(["missa", "admin", "administrator", "root", "system"]);

export const EXPECTED_TOTAL_WORDS = 3000;
export const EXPECTED_LEVEL_COUNTS: Record<WordLevel, number> = {
  A: 300,
  B: 975,
  C: 1500,
  G: 225,
};

export const LEVEL_LABELS: Record<WordLevel, { name: string; desc: string; count: number }> = {
  A: { name: "A类 · 核心必背", desc: "高频核心必背300词", count: 300 },
  B: { name: "B类 · 真题巩固", desc: "真题与常用词975词", count: 975 },
  C: { name: "C类 · 扩展阅读", desc: "扩展阅读1500词", count: 1500 },
  G: { name: "G类 · 基础自查", desc: "基础词汇自查225词", count: 225 },
};

export const FREQUENCY_TIER_LABELS = {
  ultra_high: { label: "超高频词", range: "≥ 10 次", min: 10, max: 9999 },
  high: { label: "高频词", range: "5—9 次", min: 5, max: 9 },
  medium: { label: "中频词", range: "2—4 次", min: 2, max: 4 },
  low: { label: "低频词", range: "1 次", min: 1, max: 1 },
  supplement: { label: "补充词", range: "0 次", min: 0, max: 0 },
} as const;

export const MODE_LABELS: Record<PracticeMode, { name: string; short: string; desc: string }> = {
  zh2en: {
    name: "看中文填写英文",
    short: "中译英拼写",
    desc: "展示中文释义，主动回忆并手动拼写对应英文单词",
  },
  en2zh: {
    name: "看英文填写中文",
    short: "英译中释义",
    desc: "展示英文单词，输入任意一个准确中文释义即可判定通过",
  },
  mixed: {
    name: "中英文混合练习",
    short: "双向混合",
    desc: "随机交替出现中译英与英译中，默认各占 50%",
  },
  listen: {
    name: "听音填写英文",
    short: "听音辨词",
    desc: "隐藏英文与中文，根据标准发音拼写单词，支持重复听读",
  },
  flashcard: {
    name: "快速记忆卡片",
    short: "记忆卡片",
    desc: "看词主动回忆后翻面核对，按熟悉程度标记复习节奏",
  },
};

export const MASTERY_LABELS: Record<MasteryLevel, { label: string; color: string }> = {
  unlearned: { label: "未学习", color: "text-muted-foreground bg-muted" },
  unfamiliar: { label: "不熟", color: "text-[#D99432] bg-[#D99432]/12" },
  learning: { label: "学习中", color: "text-[#176B5B] dark:text-[#55C5A5] bg-[#176B5B]/10" },
  familiar: { label: "基本掌握", color: "text-[#0F766E] dark:text-[#5EEAD4] bg-[#0F766E]/12" },
  mastered: { label: "已掌握", color: "text-[#15966A] bg-[#15966A]/14" },
};

export const SRS_INTERVAL_MINUTES = [
  10,          // stage 1: 10 分钟后
  60 * 24,     // stage 2: 1 天后
  60 * 24 * 3, // stage 3: 3 天后
  60 * 24 * 7, // stage 4: 7 天后
  60 * 24 * 14,// stage 5: 14 天后
  60 * 24 * 30,// stage 6: 30 天后
] as const;

export const DEFAULT_PRACTICE_PREFERENCES: PracticePreferences = {
  mode: "zh2en",
  scopes: ["high_freq"],
  count: 25,
  sortBy: "smart",
  mixRatio: "70_30",
  customHighPercent: 70,
  customMinFreq: 0,
  customMaxFreq: 100,
  minYearCount: 0,
  autoPlayAudio: true,
  showPhonetic: true,
  showHomophonic: true,
  showFrequency: true,
  enableTimer: true,
  autoNextOnCorrect: false,
  retryWrongAtEnd: true,
  prioritizeUnmastered: true,
};

export const CORPUS_FREQUENCY_DISCLAIMER =
  "词频数据来源于 2021—2025 年可获得的江西省普通专升本英语公开真题及回忆版样本（统计范围覆盖单选、阅读、选词填空题干与可见选项，2024 阅读部分选项及 2025 阅读题目存在缺失）。出现次数不等同于直接考查次数或未来命题概率；出现次数为 0 仅表示样本未检出，同样具有重要阅读与写作备考价值。";

export const HOMOPHONIC_DISCLAIMER =
  "中文谐音仅作辅助记忆参考，无法还原完整辅音、音长与重音，请以标准英文发音及国际音标为准。";

export const ONLINE_THRESHOLD_SECONDS = 90;

export const PRIVACY_NOTICE_SUMMARY =
  "为保障账户安全、防止异常访问及统计学习投入，拾词会在您登录和使用期间记录必要的登录 IP 地址、设备类型（电脑/手机/平板、操作系统、浏览器版本）、登录时间及有效使用时长。原始登录 IP 仅用于安全审计，默认脱敏展示且保留 30 天后自动清理，不会采集精确定位、设备指纹、键盘记录或屏幕内容。";

export const ENCOURAGEMENT_QUOTES = [
  "词根扎得深，考场读得稳。今天也认真过好这一组词。",
  "每一次主动回忆，都在把生词变成考场上的条件反射。",
  "不必追求一次完美，错词本里的每一次复盘都在提分。",
  "离专升本又近一天，把高频词和错词稳稳攥在手里。",
  "每天向前推进一点，3000 词终会成为你的底气。",
];
