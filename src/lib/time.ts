const BJ_TIMEZONE = "Asia/Shanghai";

/**
 * Format an ISO timestamp or Date in Beijing Time (Asia/Shanghai).
 */
export function formatBeijingDateTime(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "—";

  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: BJ_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}年${get("month")}月${get("day")}日 ${get("hour")}:${get("minute")}`;
}

export function formatBeijingDate(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return "—";

  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: BJ_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}年${get("month")}月${get("day")}日`;
}

/**
 * Returns YYYY-MM-DD in Beijing Time (Asia/Shanghai).
 */
export function getBeijingDateKey(input: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BJ_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(input);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Calculate whole days between today (Beijing time) and a target exam date (YYYY-MM-DD).
 */
export function getDaysUntilExam(examDate: string | null | undefined, now: Date = new Date()): number | null {
  if (!examDate) return null;
  const todayStr = getBeijingDateKey(now);
  const todayMs = Date.parse(`${todayStr}T00:00:00+08:00`);
  const targetMs = Date.parse(`${examDate}T00:00:00+08:00`);
  if (Number.isNaN(targetMs)) return null;
  return Math.ceil((targetMs - todayMs) / (1000 * 60 * 60 * 24));
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  if (s < 60) return `${s}秒`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return m > 0 ? `${h}小时${m}分` : `${h}小时`;
  }
  return rem > 0 ? `${m}分${rem}秒` : `${m}分钟`;
}

export function formatShortDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function isOnlineFromLastActive(
  lastActiveAt: string | null | undefined,
  thresholdSeconds = 90,
  nowMs = Date.now()
): boolean {
  if (!lastActiveAt) return false;
  const t = Date.parse(lastActiveAt);
  if (Number.isNaN(t)) return false;
  return nowMs - t <= thresholdSeconds * 1000;
}

export function getLastNDaysBeijing(days: number, now: Date = new Date()): string[] {
  const result: string[] = [];
  const todayStr = getBeijingDateKey(now);
  const baseMs = Date.parse(`${todayStr}T12:00:00+08:00`);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(baseMs - i * 86400_000);
    result.push(getBeijingDateKey(d));
  }
  return result;
}

/**
 * Returns natural Chinese time-of-day greeting in Beijing Time (Asia/Shanghai).
 */
export function getBeijingGreeting(now: Date = new Date()): {
  greeting: string;
  subtitle: string;
} {
  const hourStr = new Intl.DateTimeFormat("en-US", {
    timeZone: BJ_TIMEZONE,
    hour: "2-digit",
    hour12: false,
  }).format(now);
  const hour = Number(hourStr);

  if (hour >= 5 && hour < 11) {
    return { greeting: "早上好", subtitle: "清晨记忆力最佳，先唤醒一组高频考词吧。" };
  }
  if (hour >= 11 && hour < 14) {
    return { greeting: "中午好", subtitle: "趁着午间间隙，轻松巩固几个核心词。" };
  }
  if (hour >= 14 && hour < 18) {
    return { greeting: "下午好", subtitle: "保持专注节奏，把今天的词量稳稳推进。" };
  }
  if (hour >= 18 && hour < 23) {
    return { greeting: "晚上好", subtitle: "今天也来认识几个新单词，睡前复习最牢固。" };
  }
  return { greeting: "夜深了", subtitle: "轻度复习几个词后早点休息，明天效率更高。" };
}
