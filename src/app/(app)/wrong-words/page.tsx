"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ArchiveRestore, Check, History, Play, X } from "lucide-react";
import {
  Button,
  Input,
  Badge,
  ListPageSkeleton,
  PageError,
  EmptyState,
  StaleBanner,
} from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import {
  invalidateCacheKeys,
  setPreloadedSession,
  useCachedResource,
} from "@/lib/client/cache";
import { MASTERY_LABELS } from "@/lib/constants";
import { formatBeijingDateTime } from "@/lib/time";
import type { MasteryLevel, WordWithUserStat } from "@/lib/types";
import { cn } from "@/lib/utils";

const FILTERS = [
  { id: "all", label: "全部错词" },
  { id: "today", label: "今日错词" },
  { id: "7d", label: "近 7 天" },
  { id: "30d", label: "近 30 天" },
  { id: "high_freq", label: "高频错词 (≥5次)" },
  { id: "wrong_3plus", label: "错 ≥ 3 次" },
  { id: "wrong_5plus", label: "错 ≥ 5 次" },
  { id: "unmastered", label: "尚未掌握" },
  { id: "mastered", label: "已掌握的历史错词" },
];

export default function WrongWordsPage() {
  const router = useRouter();
  const [filter, setFilter] = useState("all");
  const [reviewCount, setReviewCount] = useState("25");
  const [starting, setStarting] = useState(false);

  // Word error history modal (inspect specific wrong answers!)
  const [timelineWord, setTimelineWord] = useState<{
    word: string;
    meanings: string;
    loading: boolean;
    events: Array<{
      id: string;
      question_type: string;
      user_answer: string | null;
      result: string;
      answered_at: string;
    }>;
  } | null>(null);

  const { data, loading, refreshing, error, backgroundError, refetch, mutate } =
    useCachedResource<{ items: WordWithUserStat[]; total: number }>(
      `wrong-words:${filter}`,
      `/api/user/wrong-words?filter=${filter}`,
      { staleTimeMs: 30_000 }
    );

  const items = data?.items || [];

  const handleToggleActive = async (wordId: number, nextInBook: boolean) => {
    // Optimistic update
    mutate((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((w) =>
              w.id === wordId && w.user_stat
                ? { ...w, user_stat: { ...w.user_stat, in_wrong_book: nextInBook } }
                : w
            ),
          }
        : prev
    );
    await fetch("/api/user/wrong-words", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wordId, inWrongBook: nextInBook }),
    });
    invalidateCacheKeys(["wrong-words", "dashboard", "word-state-lite"]);
  };

  const openWordHistory = async (w: WordWithUserStat) => {
    setTimelineWord({ word: w.word, meanings: w.meanings, loading: true, events: [] });
    try {
      const res = await fetch(`/api/words/${w.id}`);
      if (res.ok) {
        const json = await res.json();
        setTimelineWord({
          word: w.word,
          meanings: w.meanings,
          loading: false,
          events: json.timeline || [],
        });
      }
    } catch {
      setTimelineWord((prev) => (prev ? { ...prev, loading: false } : null));
    }
  };

  const startWrongReview = async () => {
    if (items.length === 0) return;
    setStarting(true);
    try {
      const count = Math.max(1, Math.min(items.length, Number(reviewCount) || 25));
      const ids = items.slice(0, count).map((w) => w.id);
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `错词本专项强化 · ${ids.length}词`,
          preferences: {
            mode: "mixed",
            scopes: ["custom_ids"],
            customWordIds: ids,
            count: ids.length,
            sortBy: "wrong_desc",
            mixRatio: "random",
            autoPlayAudio: true,
            showPhonetic: true,
            showHomophonic: true,
            showFrequency: true,
            enableTimer: true,
            autoNextOnCorrect: false,
            retryWrongAtEnd: true,
            prioritizeUnmastered: true,
          },
          savePreferences: false,
        }),
      });
      const json = await res.json();
      if (res.ok && json.sessionId) {
        if (json.session && Array.isArray(json.items)) {
          setPreloadedSession(json.sessionId, { session: json.session, items: json.items });
        }
        router.push(`/practice/${json.sessionId}`);
      }
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="space-y-6 lexi-enter">
      {backgroundError && (
        <StaleBanner message={backgroundError} onRetry={refetch} refreshing={refreshing} />
      )}

      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">错词本</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            默认按累计错误次数从高到低排列，历史错误轨迹永久保留。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-[var(--text-tertiary)] shrink-0">题量</span>
          <Input
            type="number"
            min={1}
            max={Math.max(1, items.length)}
            value={reviewCount}
            onChange={(e) => setReviewCount(e.target.value)}
            className="w-20 h-10 text-center font-en"
          />
          <Button
            size="md"
            loading={starting}
            disabled={items.length === 0}
            onClick={startWrongReview}
          >
            <Play className="h-4 w-4 fill-current" />
            开始错词强化 ({items.length})
          </Button>
        </div>
      </header>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={cn(
              "px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer",
              filter === f.id
                ? "border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#0B1915]"
                : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <ListPageSkeleton rows={6} />
      ) : error && !data ? (
        <PageError message={error} onRetry={refetch} />
      ) : items.length === 0 ? (
        <div className="rounded-2xl lexi-surface">
          <EmptyState
            title="该筛选条件下暂无错词"
            description="练习中首次答错的单词会自动汇入错词本，帮助你精准攻克薄弱词。"
          />
        </div>
      ) : (
        <div className="rounded-2xl lexi-surface divide-y divide-[var(--border-subtle)]">
          {items.map((w) => {
            const st = w.user_stat!;
            const mKey = st.mastery_level as MasteryLevel;
            const acc =
              st.total_attempts > 0
                ? Math.round((st.correct_count / st.total_attempts) * 1000) / 10
                : 0;
            return (
              <div
                key={w.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--bg-subtle)]/35 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-en text-lg font-semibold text-[var(--text-primary)]">
                      {w.word}
                    </span>
                    <PronunciationButton word={w.word} size="sm" />
                    <span className="font-ipa text-xs text-[var(--brand)]">/{w.phonetic}/</span>
                    <Badge variant="wrong">错 {st.wrong_count} 次</Badge>
                    <Badge variant="brand">真题 {w.total_frequency} 次</Badge>
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-lg text-xs font-medium",
                        MASTERY_LABELS[mKey]?.color
                      )}
                    >
                      {MASTERY_LABELS[mKey]?.label}
                    </span>
                  </div>
                  <p className="text-sm text-[var(--text-secondary)]">{w.meanings}</p>
                  <p className="text-xs text-[var(--text-tertiary)]">
                    累计练 {st.total_attempts} 次 · 独立率 {acc}% · 最近出错：
                    {formatBeijingDateTime(st.last_wrong_at)}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button variant="ghost" size="sm" onClick={() => void openWordHistory(w)}>
                    <History className="h-3.5 w-3.5" />
                    错误记录
                  </Button>
                  {st.in_wrong_book ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleToggleActive(w.id, false)}
                    >
                      <Check className="h-3.5 w-3.5" />
                      移出清单
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleToggleActive(w.id, true)}
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      重新加入
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Specific Wrong Answer History Modal */}
      {timelineWord && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setTimelineWord(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl lexi-surface p-6 max-h-[80vh] overflow-y-auto space-y-4 lexi-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-en text-xl font-semibold text-[var(--text-primary)]">
                  {timelineWord.word}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{timelineWord.meanings}</p>
              </div>
              <button
                type="button"
                onClick={() => setTimelineWord(null)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {timelineWord.loading ? (
              <p className="text-xs text-[var(--text-tertiary)] py-6 text-center">加载作答历史中...</p>
            ) : timelineWord.events.length === 0 ? (
              <p className="text-xs text-[var(--text-tertiary)] py-6 text-center">暂无作答明细</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {timelineWord.events.map((ev) => (
                  <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-medium text-[var(--text-primary)]">
                        {ev.result === "correct"
                          ? "独立答对"
                          : ev.result === "wrong"
                          ? "答错"
                          : ev.result === "unfamiliar"
                          ? "标记不熟"
                          : "借助提示答对"}
                      </span>
                      {ev.user_answer && (
                        <span className="ml-2 text-[var(--text-secondary)]">
                          作答：<span className="font-en">{ev.user_answer}</span>
                        </span>
                      )}
                    </div>
                    <span className="text-[var(--text-tertiary)] shrink-0">
                      {formatBeijingDateTime(ev.answered_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
