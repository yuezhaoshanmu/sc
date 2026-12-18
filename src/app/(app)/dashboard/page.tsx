"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  ChevronRight,
  PencilLine,
  Sun,
} from "lucide-react";
import {
  Button,
  DashboardSkeleton,
  PageError,
  StaleBanner,
} from "@/components/ui/primitives";
import { useCachedResource } from "@/lib/client/cache";
import { MODE_LABELS } from "@/lib/constants";
import type { PracticeMode, ProfileRecord, WordLevel } from "@/lib/types";

interface DashboardResponse {
  profile: ProfileRecord;
  todayKey: string;
  daysUntilExam: number | null;
  streakDays: number;
  encouragement: string;
  today: {
    studiedWords: number;
    dailyGoal: number;
    accuracy: number;
    attempts: number;
    practiceSeconds: number;
    newWrongCount: number;
    dueReviewCount: number;
  };
  overall: {
    totalWords: number;
    studiedCount: number;
    masteredCount: number;
    masteryRate: number;
    wrongBookCount: number;
    unfamiliarCount: number;
    highFreq: { total: number; mastered: number };
  };
  resumableSession: {
    id: string;
    title: string;
    mode: PracticeMode;
    planned_count: number;
    completed_count: number;
    updated_at: string;
  } | null;
}

function formatEditorialBeijingDate(todayKey: string): string {
  const parts = todayKey.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return todayKey;
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d, 4, 0, 0));
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const wd = weekdays[dt.getUTCDay()];
  return `${m} 月 ${d} 日  ·  ${wd}`;
}

export default function DashboardPage() {
  const { data, loading, error, backgroundError, refetch } =
    useCachedResource<DashboardResponse>("dashboard", "/api/user/dashboard", {
      staleTimeMs: 30_000,
    });

  if (loading && !data) return <DashboardSkeleton />;
  if (error && !data) return <PageError message={error} onRetry={refetch} />;
  if (!data) return null;

  const { profile, today, overall, resumableSession: unfinishedSession, streakDays, daysUntilExam } = data;
  const goalPct =
    today.dailyGoal > 0 ? Math.min(100, Math.round((today.studiedWords / today.dailyGoal) * 100)) : 0;

  // Hero state priority (matching Lexi-UI Screen 01 spec):
  // 1. Unfinished session -> "接着上次，再背几个词。" + "继续第 X 题 →"
  // 2. Due review > 0 -> "今天有 N 个词，到了复习时间。" + "开始今日复习 →"
  // 3. New / fresh user -> "今天也来，认识几个新词。" + "开始今日练习 →"
  const nextQuestionNum = unfinishedSession
    ? Math.min(unfinishedSession.planned_count, unfinishedSession.completed_count + 1)
    : 1;

  return (
    <div className="space-y-10 lexi-enter">
      {backgroundError && <StaleBanner message={backgroundError} onRetry={refetch} />}

      {/* 1. Editorial Hero Section (Screen 01) */}
      <section className="grid lg:grid-cols-12 gap-8 items-center pb-10 border-b border-[var(--border-subtle)]">
        {/* Left: Date + Two-line Serif Headline + Primary Action */}
        <div className="lg:col-span-5 space-y-5">
          <div className="flex flex-wrap items-center gap-3 text-[13.5px] text-[var(--text-secondary)]">
            <span className="inline-block w-4 h-[1.5px] bg-[var(--terracotta)]" aria-hidden="true" />
            <span>{formatEditorialBeijingDate(data.todayKey)}</span>
            {daysUntilExam !== null && (
              <>
                <span aria-hidden="true" className="text-[var(--border-strong)]">|</span>
                <span className="text-[var(--brand)] font-medium">
                  距考试 {daysUntilExam} 天
                </span>
              </>
            )}
          </div>

          {unfinishedSession ? (
            <>
              <h1 className="font-serif-zh text-[34px] sm:text-[42px] font-bold leading-[1.22] tracking-tight text-[var(--text-primary)]">
                接着上次，
                <br />
                再背几个词。
              </h1>
              <p className="text-[14.5px] text-[var(--text-secondary)] flex items-center gap-2.5">
                <span>{MODE_LABELS[unfinishedSession.mode]?.name || "单词练习"}</span>
                <span className="text-[var(--border-strong)]" aria-hidden="true">|</span>
                <span>
                  上次已答 {unfinishedSession.completed_count} / {unfinishedSession.planned_count} 题
                </span>
              </p>
              <div className="flex flex-wrap items-center gap-5 pt-2">
                <Link href={`/practice/${unfinishedSession.id}`}>
                  <Button size="lg" className="h-12 px-6 text-[15px]">
                    继续第 {nextQuestionNum} 题
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link
                  href="/practice"
                  className="inline-flex items-center gap-1 text-[14.5px] text-[var(--text-secondary)] hover:text-[var(--brand)] transition-colors py-2"
                >
                  开始新练习
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          ) : today.dueReviewCount > 0 ? (
            <>
              <h1 className="font-serif-zh text-[34px] sm:text-[42px] font-bold leading-[1.22] tracking-tight text-[var(--text-primary)]">
                今天有 {today.dueReviewCount} 个词，
                <br />
                到了复习时间。
              </h1>
              <p className="text-[14.5px] text-[var(--text-secondary)]">
                先试着回忆意思，想不起来再核对释义。
              </p>
              <div className="flex flex-wrap items-center gap-5 pt-2">
                <Link href="/review">
                  <Button size="lg" className="h-12 px-6 text-[15px]">
                    开始今日复习
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link
                  href="/practice"
                  className="inline-flex items-center gap-1 text-[14.5px] text-[var(--text-secondary)] hover:text-[var(--brand)] transition-colors py-2"
                >
                  开始新练习
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          ) : (
            <>
              <h1 className="font-serif-zh text-[34px] sm:text-[42px] font-bold leading-[1.22] tracking-tight text-[var(--text-primary)]">
                今天也来，
                <br />
                认识几个新词。
              </h1>
              <p className="text-[14.5px] text-[var(--text-secondary)]">
                你好，{profile.username} · 从真题高频词开始，每天 {today.dailyGoal} 词刚刚好。
              </p>
              <div className="flex flex-wrap items-center gap-5 pt-2">
                <Link href="/practice">
                  <Button size="lg" className="h-12 px-6 text-[15px]">
                    开始今日练习
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link
                  href="/wordbank"
                  className="inline-flex items-center gap-1 text-[14.5px] text-[var(--text-secondary)] hover:text-[var(--brand)] transition-colors py-2"
                >
                  浏览全部词库
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          )}
        </div>

        {/* Right: Borderless Tranquil Lake SVG Illustration */}
        <div className="lg:col-span-7 relative overflow-hidden">
          <img
            src="/assets/lexi-lake.svg"
            alt=""
            aria-hidden="true"
            className="w-full h-auto max-h-[270px] object-contain dark:opacity-25 select-none pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-[var(--bg-page)] to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-[var(--bg-page)] to-transparent"
          />
        </div>
      </section>

      {/* 2. Bottom Split: Left "接下来" (Action List) | Right "今日进度" */}
      <section className="grid lg:grid-cols-12 gap-10 lg:gap-0">
        {/* Left: 接下来 */}
        <div className="lg:col-span-7 lg:pr-12">
          <h2 className="font-serif-zh text-[20px] font-bold text-[var(--text-primary)] mb-5">
            接下来
          </h2>

          <div className="divide-y divide-[var(--border-subtle)]">
            {/* Row 1: 今日复习 */}
            <Link
              href="/review"
              className="group flex items-center justify-between gap-4 py-5 transition-colors hover:bg-[var(--bg-subtle)]/40 -mx-3 px-3 rounded-xl"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="h-11 w-11 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                  <CalendarClock className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                    今日复习
                    <span className="ml-2 text-[14px] font-normal text-[var(--text-secondary)]">
                      {today.dueReviewCount} 词
                    </span>
                  </p>
                  <p className="text-[13.5px] text-[var(--text-secondary)] mt-0.5 truncate">
                    今天到期的词，先回忆再核对。
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[14px] text-[var(--brand)] font-medium shrink-0 group-hover:translate-x-0.5 transition-transform">
                去复习
                <ChevronRight className="h-4 w-4" />
              </span>
            </Link>

            {/* Row 2: 错词重练 */}
            <Link
              href="/wrong-words"
              className="group flex items-center justify-between gap-4 py-5 transition-colors hover:bg-[var(--bg-subtle)]/40 -mx-3 px-3 rounded-xl"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="h-11 w-11 rounded-full bg-[var(--terracotta-soft)] text-[var(--terracotta)] flex items-center justify-center shrink-0">
                  <PencilLine className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                    错词重练
                    <span className="ml-2 text-[14px] font-normal text-[var(--text-secondary)]">
                      {overall.wrongBookCount ?? 0} 词
                    </span>
                  </p>
                  <p className="text-[13.5px] text-[var(--text-secondary)] mt-0.5 truncate">
                    从错得最多的词开始。
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[14px] text-[var(--brand)] font-medium shrink-0 group-hover:translate-x-0.5 transition-transform">
                去重练
                <ChevronRight className="h-4 w-4" />
              </span>
            </Link>

            {/* Row 3: 高频词 */}
            <Link
              href="/practice?scope=high_freq"
              className="group flex items-center justify-between gap-4 py-5 transition-colors hover:bg-[var(--bg-subtle)]/40 -mx-3 px-3 rounded-xl"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="h-11 w-11 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                    高频词
                    <span className="ml-2 text-[14px] font-normal text-[var(--text-secondary)]">
                      {overall.highFreq?.total ?? 234} 词
                    </span>
                  </p>
                  <p className="text-[13.5px] text-[var(--text-secondary)] mt-0.5 truncate">
                    先练一组真题中常见的单词（累计出现 ≥ 5 次）。
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[14px] text-[var(--brand)] font-medium shrink-0 group-hover:translate-x-0.5 transition-transform">
                选词练习
                <ChevronRight className="h-4 w-4" />
              </span>
            </Link>
          </div>
        </div>

        {/* Right: 今日进度 */}
        <div className="lg:col-span-5 lg:pl-12 lg:border-l border-[var(--border-subtle)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-serif-zh text-[20px] font-bold text-[var(--text-primary)]">
                今日进度
              </h2>
              <Sun className="h-4 w-4 text-[var(--terracotta)]" aria-hidden="true" />
            </div>

            <div className="flex items-baseline gap-2">
              <span className="font-serif-zh text-[48px] font-normal leading-none text-[var(--brand)] tabular-nums">
                {today.studiedWords}
              </span>
              <span className="text-[16px] text-[var(--text-secondary)]">
                / {today.dailyGoal} 词
              </span>
            </div>

            {/* Single Clean Thin Progress Line */}
            <div className="mt-5 h-1.5 w-full rounded-full bg-[var(--border-subtle)]/70 overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-300"
                style={{ width: `${goalPct}%` }}
              />
            </div>

            {/* Clean Key-Value Rows */}
            <div className="mt-6 space-y-3 text-[14.5px]">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">连续学习</span>
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {streakDays} 天
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">累计已学</span>
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {overall.studiedCount ?? 0} 词
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">今日正确率</span>
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {today.attempts > 0 ? `${today.accuracy}%` : "暂无答题"}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-7 pt-4">
            <Link
              href="/analytics"
              className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--brand)] hover:underline underline-offset-4"
            >
              查看学习分析
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
