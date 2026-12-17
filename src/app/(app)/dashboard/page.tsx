"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  BookMarked,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Flame,
  HelpCircle,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import {
  Button,
  Badge,
  ProgressBar,
  DashboardSkeleton,
  PageError,
  Skeleton,
  StaleBanner,
} from "@/components/ui/primitives";
import { useCachedResource } from "@/lib/client/cache";
import { LEVEL_LABELS, MODE_LABELS } from "@/lib/constants";
import { formatBeijingDate, formatDuration, getBeijingGreeting } from "@/lib/time";
import type { DailyTrendPoint, HeatmapDay } from "@/components/charts/study-charts";
import type { PracticeMode, ProfileRecord, WordLevel } from "@/lib/types";
import { cn } from "@/lib/utils";

// Lazy-load Recharts charts so they NEVER block Dashboard first paint or main JS bundle!
const StudyWordsChart = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.StudyWordsChart),
  { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> }
);
const AccuracyTrendChart = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.AccuracyTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> }
);
const DurationTrendChart = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.DurationTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> }
);
const StudyHeatmap = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.StudyHeatmap),
  { ssr: false, loading: () => <Skeleton className="h-28 w-full" /> }
);

interface DashboardResponse {
  profile: ProfileRecord;
  todayKey: string;
  daysUntilExam: number | null;
  streakDays: number;
  encouragement: string;
  today: {
    studiedWords: number;
    dailyGoal: number;
    attempts: number;
    correct: number;
    accuracy: number;
    practiceSeconds: number;
    siteSeconds: number;
    newWrong: number;
    dueReviewCount: number;
  };
  overall: {
    totalWords: number;
    studiedCount: number;
    masteredCount: number;
    masteryRate: number;
    wrongBookCount: number;
    unfamiliarCount: number;
    levels: Record<WordLevel, { total: number; studied: number; mastered: number }>;
    highFreq: { total: number; mastered: number };
  };
  resumableSession: {
    id: string;
    title: string;
    mode: PracticeMode;
    planned_count: number;
    completed_count: number;
  } | null;
  trend7: DailyTrendPoint[];
  trend30: DailyTrendPoint[];
  heatmap: HeatmapDay[];
}

function CircularGoalRing({ value, max }: { value: number; max: number }) {
  const safeMax = Math.max(1, max);
  const pct = Math.min(100, Math.round((value / safeMax) * 100));
  const r = 42;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <div className="relative h-24 w-24 shrink-0 flex items-center justify-center">
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--bg-subtle)"
          strokeWidth="7"
        />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={pct >= 100 ? "var(--correct)" : "var(--brand)"}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-en text-xl font-semibold text-[var(--text-primary)] leading-none">
          {pct}%
        </span>
        <span className="text-[10px] text-[var(--text-tertiary)] mt-1">今日目标</span>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { data, loading, refreshing, error, backgroundError, refetch } =
    useCachedResource<DashboardResponse>("dashboard", "/api/user/dashboard", {
      staleTimeMs: 30_000,
    });
  const [chartRange, setChartRange] = useState<"7d" | "30d">("7d");
  const [showInsights, setShowInsights] = useState(true);

  const greetingInfo = useMemo(() => getBeijingGreeting(), []);

  if (loading && !data) return <DashboardSkeleton />;
  if (error && !data) return <PageError message={error} onRetry={refetch} />;
  if (!data) return null;

  const trend = chartRange === "7d" ? data.trend7 : data.trend30;
  const remainingToday = Math.max(0, data.today.dailyGoal - data.today.studiedWords);
  const goalDone = remainingToday === 0 && data.today.dailyGoal > 0;

  return (
    <div className="space-y-7 lexi-enter">
      {backgroundError && (
        <StaleBanner message={backgroundError} onRetry={refetch} refreshing={refreshing} />
      )}

      {/* 1. First Visual Area: Quiet Natural Greeting + Real Exam Countdown */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-tertiary)] mb-1.5">
            <span>{formatBeijingDate(new Date())}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-[var(--brand)] font-medium">
              <Flame className="h-3.5 w-3.5" />
              连续学习 {data.streakDays} 天
            </span>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[var(--text-primary)]">
            {greetingInfo.greeting}，{data.profile.username}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {goalDone
              ? "今天的背词目标已经完成，趁热复习几组错词效果更好。"
              : remainingToday <= 10 && data.today.studiedWords > 0
              ? `再学习 ${remainingToday} 个单词，就完成今日目标了。`
              : greetingInfo.subtitle}
          </p>
        </div>

        {/* Exam Countdown Pill (strictly real exam_date or setup link) */}
        <div className="shrink-0">
          {data.daysUntilExam !== null ? (
            <Link
              href="/settings"
              className="inline-flex items-center gap-3 rounded-2xl lexi-surface px-4 py-3 hover:border-[var(--brand)]/50 transition-colors"
            >
              <div className="h-9 w-9 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
                <Calendar className="h-4 w-4" />
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-tertiary)]">距离专升本考试</p>
                <p className="text-base font-semibold text-[var(--text-primary)] leading-tight mt-0.5">
                  {data.daysUntilExam >= 0 ? (
                    <>
                      <span className="font-en text-lg text-[var(--brand)]">{data.daysUntilExam}</span>{" "}
                      天
                    </>
                  ) : (
                    "已开考"
                  )}
                </p>
              </div>
            </Link>
          ) : (
            <Link
              href="/settings"
              className="inline-flex items-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)] hover:border-[var(--brand)] hover:text-[var(--brand)] transition-colors"
            >
              <Calendar className="h-3.5 w-3.5" />
              设置专升本考试日期
            </Link>
          )}
        </div>
      </header>

      {/* 2. Hero Today Focus Module: One Click to Start Learning */}
      <section className="rounded-2xl lexi-surface p-6 sm:p-7">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-5 sm:gap-6">
            <CircularGoalRing value={data.today.studiedWords} max={data.today.dailyGoal} />

            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">今日学习进度</span>
                {goalDone && (
                  <Badge variant="correct">
                    <CheckCircle2 className="h-3 w-3" />
                    今日已达标
                  </Badge>
                )}
              </div>

              <div className="flex items-baseline gap-2">
                <span className="font-en text-3xl sm:text-4xl font-semibold text-[var(--text-primary)] tracking-tight">
                  {data.today.studiedWords}
                </span>
                <span className="text-sm text-[var(--text-tertiary)]">
                  / {data.today.dailyGoal} 词
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                <span>
                  待复习{" "}
                  <strong
                    className={cn(
                      "font-en",
                      data.today.dueReviewCount > 0
                        ? "text-[var(--unfamiliar)]"
                        : "text-[var(--text-primary)]"
                    )}
                  >
                    {data.today.dueReviewCount}
                  </strong>{" "}
                  词
                </span>
                <span>
                  今日正确率{" "}
                  <strong className="font-en text-[var(--correct)]">{data.today.accuracy}%</strong>
                </span>
                <span>
                  有效时长{" "}
                  <strong className="text-[var(--text-primary)]">
                    {formatDuration(data.today.practiceSeconds)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Primary Single Focus CTA */}
          <div className="flex flex-col sm:flex-row md:flex-col items-stretch gap-2.5 md:min-w-[210px]">
            {data.resumableSession ? (
              <>
                <Link href={`/practice/${data.resumableSession.id}`} className="block">
                  <Button size="lg" className="w-full h-12 text-[15px] justify-between px-5">
                    <span className="inline-flex items-center gap-2">
                      <RotateCcw className="h-4 w-4" />
                      继续上次练习
                    </span>
                    <span className="font-en text-xs opacity-90">
                      {data.resumableSession.completed_count}/{data.resumableSession.planned_count}
                    </span>
                  </Button>
                </Link>
                <Link href="/practice" className="block">
                  <Button variant="outline" size="md" className="w-full text-xs">
                    开启新一轮自定义练习
                  </Button>
                </Link>
              </>
            ) : (
              <>
                <Link href="/practice" className="block">
                  <Button size="lg" className="w-full h-12 text-[15px] px-6">
                    <Play className="h-4 w-4 fill-current" />
                    开始学习
                    <ArrowRight className="h-4 w-4 ml-1" />
                  </Button>
                </Link>
                {data.today.dueReviewCount > 0 && (
                  <Link href="/review" className="block">
                    <Button variant="outline" size="md" className="w-full text-xs">
                      <CalendarClock className="h-3.5 w-3.5 text-[var(--brand)]" />
                      先完成 {data.today.dueReviewCount} 词到期复习
                    </Button>
                  </Link>
                )}
              </>
            )}
          </div>
        </div>

        {data.resumableSession && (
          <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="truncate">
              未完成：{MODE_LABELS[data.resumableSession.mode]?.short} · {data.resumableSession.title}
            </span>
            <span className="shrink-0 text-[var(--text-tertiary)]">进度已云端保存</span>
          </div>
        )}
      </section>

      {/* 3. Lightweight Secondary Quick Actions (4 quiet tiles) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Link
          href="/review"
          className="group rounded-2xl lexi-surface p-4 hover:border-[var(--brand)]/50 transition-all duration-150"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="h-8 w-8 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
              <CalendarClock className="h-4 w-4" />
            </div>
            <Badge variant={data.today.dueReviewCount > 0 ? "unfamiliar" : "default"}>
              {data.today.dueReviewCount} 词
            </Badge>
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand)] transition-colors">
            今日复习
          </p>
          <p className="text-xs text-[var(--text-tertiary)] mt-0.5">到期间隔强化</p>
        </Link>

        <Link
          href="/practice?preset=high_freq"
          className="group rounded-2xl lexi-surface p-4 hover:border-[var(--brand)]/50 transition-all duration-150"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="h-8 w-8 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
              <Sparkles className="h-4 w-4" />
            </div>
            <Badge variant="brand">
              {data.overall.highFreq.mastered}/{data.overall.highFreq.total}
            </Badge>
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand)] transition-colors">
            高频词冲刺
          </p>
          <p className="text-xs text-[var(--text-tertiary)] mt-0.5">真题出现 ≥ 5 次</p>
        </Link>

        <Link
          href="/wrong-words"
          className="group rounded-2xl lexi-surface p-4 hover:border-[var(--brand)]/50 transition-all duration-150"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="h-8 w-8 rounded-xl bg-[var(--wrong-soft)] text-[var(--wrong)] flex items-center justify-center">
              <BookMarked className="h-4 w-4" />
            </div>
            <Badge variant={data.overall.wrongBookCount > 0 ? "wrong" : "default"}>
              {data.overall.wrongBookCount} 词
            </Badge>
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand)] transition-colors">
            错词强化
          </p>
          <p className="text-xs text-[var(--text-tertiary)] mt-0.5">攻克累计失分词</p>
        </Link>

        <Link
          href="/unfamiliar"
          className="group rounded-2xl lexi-surface p-4 hover:border-[var(--brand)]/50 transition-all duration-150"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="h-8 w-8 rounded-xl bg-[var(--unfamiliar-soft)] text-[var(--unfamiliar)] flex items-center justify-center">
              <HelpCircle className="h-4 w-4" />
            </div>
            <Badge variant={data.overall.unfamiliarCount > 0 ? "unfamiliar" : "default"}>
              {data.overall.unfamiliarCount} 词
            </Badge>
          </div>
          <p className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand)] transition-colors">
            不熟词强化
          </p>
          <p className="text-xs text-[var(--text-tertiary)] mt-0.5">主动标记生词</p>
        </Link>
      </section>

      {/* 4. Calm Mastery Overview */}
      <section className="rounded-2xl lexi-surface p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">3000 词掌握进度</h2>
            <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
              已学 {data.overall.studiedCount} 词 · 已掌握 {data.overall.masteredCount} 词（总体掌握率{" "}
              {data.overall.masteryRate}%）
            </p>
          </div>
          <Link
            href="/wordbank"
            className="text-xs font-medium text-[var(--brand)] hover:underline underline-offset-4"
          >
            浏览全部词库 →
          </Link>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3.5">
          {[
            {
              label: "3000 词整体掌握",
              mastered: data.overall.masteredCount,
              total: data.overall.totalWords,
            },
            {
              label: "真题高频词（≥5次）",
              mastered: data.overall.highFreq.mastered,
              total: data.overall.highFreq.total,
            },
            ...(["A", "B", "C", "G"] as WordLevel[]).map((lvl) => ({
              label: LEVEL_LABELS[lvl].name,
              mastered: data.overall.levels[lvl].mastered,
              total: data.overall.levels[lvl].total,
            })),
          ].map((bar) => {
            const pct = bar.total > 0 ? Math.round((bar.mastered / bar.total) * 1000) / 10 : 0;
            return (
              <div key={bar.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-primary)]">{bar.label}</span>
                  <span className="font-en text-[var(--text-tertiary)]">
                    {bar.mastered}/{bar.total} ({pct}%)
                  </span>
                </div>
                <ProgressBar value={bar.mastered} max={bar.total} className="h-1.5" />
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Lower-Priority Learning Trends & Study Heatmap (Lazy-loaded) */}
      <section className="rounded-2xl lexi-surface p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">学习趋势与打卡日历</h2>
            <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
              每日词量、独立正确率与有效投入时长（按北京时间）
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-0.5">
              {(["7d", "30d"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setChartRange(r)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors",
                    chartRange === r
                      ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)]"
                  )}
                >
                  近 {r === "7d" ? "7 天" : "30 天"}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowInsights((v) => !v)}
              className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer px-1.5"
            >
              {showInsights ? "收起" : "展开"}
            </button>
          </div>
        </div>

        {showInsights && (
          <div className="space-y-6">
            <div className="grid lg:grid-cols-3 gap-6">
              <div>
                <p className="text-xs text-[var(--text-secondary)] mb-2">每日学习词数与错词</p>
                <StudyWordsChart data={trend} />
              </div>
              <div>
                <p className="text-xs text-[var(--text-secondary)] mb-2">独立正确率变化 (%)</p>
                <AccuracyTrendChart data={trend} />
              </div>
              <div>
                <p className="text-xs text-[var(--text-secondary)] mb-2">有效学习时长 (分钟)</p>
                <DurationTrendChart data={trend} />
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--border-subtle)]">
              <StudyHeatmap data={data.heatmap} />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
