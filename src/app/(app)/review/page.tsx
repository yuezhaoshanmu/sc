"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronDown, HelpCircle } from "lucide-react";
import {
  Button,
  ListPageSkeleton,
  PageError,
  EmptyState,
  StaleBanner,
} from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import { setPreloadedSession, useCachedResource } from "@/lib/client/cache";
import { DEFAULT_PRACTICE_PREFERENCES } from "@/lib/constants";
import { formatBeijingDateTime } from "@/lib/time";
import type { MasteryLevel, WordRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface ReviewWordRow {
  id: number;
  word: string;
  phonetic: string;
  chinese_pronunciation: string;
  meanings: string;
  total_frequency: number;
  original_level: string;
  original_group: string;
  user_stat: {
    review_stage: number;
    next_review_at: string | null;
    wrong_count: number;
    unfamiliar_count: number;
    mastery_level: MasteryLevel;
  } | null;
}

interface ReviewResponse {
  dueCount: number;
  dueItems: ReviewWordRow[];
  upcomingItems: ReviewWordRow[];
}

export default function TodayReviewPage() {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [hideMeanings, setHideMeanings] = useState(true); // Default ON: recall before revealing (Screen 07!)
  const [revealedIds, setRevealedIds] = useState<Set<number>>(new Set());
  const [showRules, setShowRules] = useState(false);

  const { data, loading, error, backgroundError, refetch } =
    useCachedResource<ReviewResponse>("review", "/api/user/review", {
      staleTimeMs: 30_000,
    });

  const startReviewPractice = async () => {
    if (!data || data.dueItems.length === 0) return;
    setStarting(true);
    try {
      const ids = data.dueItems.slice(0, 50).map((i) => i.id);
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `今日智能复习 · ${ids.length}词`,
          preferences: {
            ...DEFAULT_PRACTICE_PREFERENCES,
            mode: "mixed",
            scopes: ["custom_ids"],
            customWordIds: ids,
            count: ids.length,
            sortBy: "smart",
          },
          savePreferences: false,
        }),
      });
      const json = await res.json();
      if (res.ok && json.sessionId) {
        if (json.session && json.items) {
          setPreloadedSession(json.sessionId, {
            session: json.session,
            items: json.items,
            synonyms: json.synonyms || {},
          });
        }
        router.push(`/practice/${json.sessionId}`);
      }
    } finally {
      setStarting(false);
    }
  };

  const toggleRevealRow = (wordId: number) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(wordId)) next.delete(wordId);
      else next.add(wordId);
      return next;
    });
  };

  if (loading && !data) return <ListPageSkeleton rows={6} />;
  if (error && !data) return <PageError message={error} onRetry={refetch} />;
  if (!data) return null;

  return (
    <div className="space-y-8 lexi-enter">
      {/* Header Row (Screen 07) */}
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-serif-zh text-[34px] sm:text-[40px] font-bold tracking-tight text-[var(--text-primary)]">
          今日复习
        </h1>

        <button
          type="button"
          onClick={() => setShowRules((v) => !v)}
          className="inline-flex items-center gap-1.5 text-[13.5px] text-[var(--text-secondary)] hover:text-[var(--brand)] transition-colors cursor-pointer"
        >
          <span>复习规则</span>
          <HelpCircle className="h-4 w-4" />
        </button>
      </div>

      {showRules && (
        <div className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-5 py-4 text-[13px] text-[var(--text-secondary)] leading-relaxed lexi-enter">
          间隔重复节奏：第 1 次 10 分钟后 → 第 2 次 1 天后 → 第 3 次 3 天后 → 第 4 次 7 天后 → 第 5 次 14 天后 → 第 6 次 30 天后。答错或点击「不熟」会自动缩短复习间隔，优先安排高频、易错且已到期的单词。
        </div>
      )}

      {backgroundError && (
        <StaleBanner
          message="复习队列后台刷新超时，当前保留已加载列表"
          onRetry={refetch}
        />
      )}

      {/* Main 2-Column Layout (Screen 07: Left Deep Emerald Bookmark Card | Right Due List) */}
      <div className="grid lg:grid-cols-12 gap-10 items-start">
        {/* Left: Deep Emerald Bookmark Summary Card */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24">
          <div className="relative rounded-2xl bg-[var(--brand)] text-white dark:bg-[#163C33] dark:text-[#EFECE4] p-7 space-y-6">
            {/* Signature Terracotta Bookmark Ribbon */}
            <svg
              width="20"
              height="34"
              viewBox="0 0 20 34"
              fill="none"
              aria-hidden="true"
              className="absolute top-0 right-6"
            >
              <path d="M0 0H20V34L10 26L0 34V0Z" className="fill-[var(--bookmark)]" />
            </svg>

            <div className="space-y-3">
              <p className="text-[13.5px] opacity-85">已到复习时间</p>
              <div className="flex items-baseline gap-2">
                <span className="font-serif-zh text-[54px] font-normal leading-none tabular-nums">
                  {data.dueCount}
                </span>
                <span className="text-[16px] opacity-85">词</span>
              </div>
            </div>

            <div className="border-t border-white/15 pt-5 space-y-5">
              <p className="text-[14px] leading-relaxed opacity-90">
                {data.dueCount > 0 ? (
                  <>
                    先试着回忆意思，
                    <br />
                    想不起来再看释义。
                  </>
                ) : (
                  <>
                    今日到期的复习任务已清空，
                    <br />
                    可以去学一组新词或巩固不熟词。
                  </>
                )}
              </p>

              {data.dueCount > 0 ? (
                <Button
                  size="lg"
                  loading={starting}
                  onClick={startReviewPractice}
                  className="w-full h-12 bg-white text-[#172F2B] hover:bg-white/90 text-[15px] font-semibold"
                >
                  开始复习
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  size="lg"
                  onClick={() => router.push("/practice")}
                  className="w-full h-12 bg-white text-[#172F2B] hover:bg-white/90 text-[15px] font-semibold"
                >
                  去练一组新词
                  <ArrowRight className="h-4 w-4" />
                </Button>
              )}

              <div className="flex items-center justify-between text-[12.5px] opacity-80 pt-1">
                <Link href="/unfamiliar" className="hover:underline underline-offset-4">
                  查看不熟词汇 →
                </Link>
                <Link href="/wrong-words" className="hover:underline underline-offset-4">
                  错词本 →
                </Link>
              </div>
            </div>
          </div>
        </aside>

        {/* Right: Due Review Queue with Recall-First Meaning Mask */}
        <section className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-serif-zh text-[20px] font-bold text-[var(--text-primary)]">
              待复习清单
            </h2>

            {data.dueItems.length > 0 && (
              <label className="inline-flex items-center gap-2 text-[13.5px] text-[var(--text-secondary)] cursor-pointer select-none">
                <button
                  type="button"
                  role="switch"
                  aria-checked={hideMeanings}
                  onClick={() => {
                    setHideMeanings((v) => !v);
                    setRevealedIds(new Set());
                  }}
                  className={cn(
                    "relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer",
                    hideMeanings ? "bg-[var(--brand)]" : "bg-[var(--border-strong)]"
                  )}
                >
                  <span
                    className={cn(
                      "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform",
                      hideMeanings ? "translate-x-[18px]" : "translate-x-[3px]"
                    )}
                  />
                </button>
                <span>隐藏释义</span>
              </label>
            )}
          </div>

          {data.dueItems.length === 0 ? (
            <div className="py-12 border-t border-[var(--border-subtle)]">
              <EmptyState
                title="暂无到期复习单词"
                description="完成新词练习后，系统会自动按间隔重复节奏把单词排入这里。"
                action={
                  <Link href="/practice">
                    <Button variant="outline">去开始一组练习</Button>
                  </Link>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[14.5px]">
                <thead>
                  <tr className="border-y border-[var(--border-subtle)] text-left text-[12.5px] font-normal text-[var(--text-tertiary)]">
                    <th className="py-3 pr-3 font-normal">单词</th>
                    <th className="py-3 px-2 font-normal">真题次数</th>
                    <th className="py-3 px-2 font-normal">累计错误</th>
                    <th className="py-3 pl-2 text-right font-normal" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.dueItems.map((row) => {
                    const isRevealed = !hideMeanings || revealedIds.has(row.id);
                    return (
                      <React.Fragment key={row.id}>
                        <tr className="hover:bg-[var(--bg-subtle)]/35 transition-colors">
                          <td className="py-4 pr-3">
                            <div className="inline-flex items-center gap-2">
                              <span className="font-en text-[18px] font-medium text-[var(--text-primary)]">
                                {row.word}
                              </span>
                              <PronunciationButton word={row.word} size="sm" />
                            </div>
                            {isRevealed && (
                              <div className="mt-1.5 space-y-0.5 text-[13.5px] lexi-enter">
                                <p className="text-[var(--text-primary)]">{row.meanings}</p>
                                <p className="font-ipa text-[12px] text-[var(--text-tertiary)]">
                                  /{row.phonetic}/ · 第 {(row.user_stat?.review_stage ?? 0) + 1} 阶段 · 到期{" "}
                                  {formatBeijingDateTime(row.user_stat?.next_review_at ?? null)}
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="py-4 px-2 text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                            {row.total_frequency} 次
                          </td>
                          <td className="py-4 px-2 text-[var(--text-secondary)] whitespace-nowrap tabular-nums">
                            {row.user_stat?.wrong_count ?? 0} 次
                          </td>
                          <td className="py-4 pl-2 text-right whitespace-nowrap">
                            {hideMeanings && (
                              <button
                                type="button"
                                onClick={() => toggleRevealRow(row.id)}
                                className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[var(--brand)] hover:underline cursor-pointer"
                              >
                                {isRevealed ? "收起释义" : "查看释义"}
                                <ChevronDown
                                  className={cn(
                                    "h-3.5 w-3.5 transition-transform",
                                    isRevealed && "rotate-180"
                                  )}
                                />
                              </button>
                            )}
                          </td>
                        </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Upcoming Preview (Quiet footer section) */}
          {data.upcomingItems.length > 0 && (
            <div className="pt-6 space-y-3">
              <h3 className="text-[14px] font-medium text-[var(--text-secondary)]">
                即将到期（{data.upcomingItems.length} 词）
              </h3>
              <div className="flex flex-wrap gap-2">
                {data.upcomingItems.slice(0, 12).map((row) => (
                  <span
                    key={row.id}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-[13px]"
                  >
                    <span className="font-en font-medium text-[var(--text-primary)]">
                      {row.word}
                    </span>
                    <span className="text-[11.5px] text-[var(--text-tertiary)]">
                      {formatBeijingDateTime(row.user_stat?.next_review_at ?? null)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
