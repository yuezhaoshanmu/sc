"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ChevronRight,
  MoreHorizontal,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  Button,
  Badge,
  ListPageSkeleton,
  PageError,
  EmptyState,
  StaleBanner,
  Skeleton,
} from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import {
  invalidateCacheKeys,
  setPreloadedSession,
  useCachedResource,
} from "@/lib/client/cache";
import { DEFAULT_PRACTICE_PREFERENCES } from "@/lib/constants";
import { formatBeijingDateTime } from "@/lib/time";
import type { MasteryLevel, WordRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface WrongRow {
  id: number;
  word: string;
  phonetic: string;
  chinese_pronunciation: string;
  meanings: string;
  total_frequency: number;
  original_level: string;
  original_group: string;
  user_stat: {
    wrong_count: number;
    unfamiliar_count: number;
    correct_count: number;
    total_attempts: number;
    mastery_level: MasteryLevel;
    in_wrong_book: boolean;
    last_wrong_at: string | null;
  };
}

const PRIMARY_FILTERS = [
  { id: "all", label: "全部" },
  { id: "today", label: "今天" },
  { id: "7d", label: "近 7 天" },
  { id: "unmastered", label: "尚未掌握" },
];

const EXTRA_FILTERS = [
  { id: "30d", label: "近 30 天" },
  { id: "high_freq", label: "高频错词 (≥5次)" },
  { id: "wrong_3plus", label: "累计错 ≥ 3 次" },
  { id: "wrong_5plus", label: "累计错 ≥ 5 次" },
  { id: "mastered", label: "已掌握的历史错词" },
];

export default function WrongWordsPage() {
  const router = useRouter();
  const [filter, setFilter] = useState("all");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [reviewCountChoice, setReviewCountChoice] = useState<"all" | number>("all");
  const [starting, setStarting] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);

  // Error history modal
  const [historyRow, setHistoryRow] = useState<WrongRow | null>(null);
  const [historyTimeline, setHistoryTimeline] = useState<
    Array<{ id: string; user_answer: string | null; result: string; answered_at: string }>
  >([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const { data, loading, error, backgroundError, refetch, mutate } = useCachedResource<{
    items: WrongRow[];
  }>(`wrong-words:${filter}`, `/api/user/wrong-words?filter=${filter}`, {
    staleTimeMs: 30_000,
  });

  const items = useMemo(() => data?.items || [], [data]);
  const totalWrongAttempts = useMemo(
    () => items.reduce((sum, r) => sum + (r.user_stat?.wrong_count || 0), 0),
    [items]
  );

  const effectivePracticeCount =
    reviewCountChoice === "all"
      ? items.length
      : Math.min(reviewCountChoice, items.length);

  const openErrorHistory = async (row: WrongRow) => {
    setHistoryRow(row);
    setHistoryTimeline([]);
    setLoadingHistory(true);
    try {
      const res = await fetch(`/api/words/${row.id}`);
      if (res.ok) {
        const json = await res.json();
        setHistoryTimeline(json.timeline || []);
      }
    } finally {
      setLoadingHistory(false);
    }
  };

  const startPracticeWrong = async () => {
    if (items.length === 0) return;
    setStarting(true);
    try {
      const ids = items.slice(0, effectivePracticeCount).map((i) => i.id);
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `错词重练 · ${ids.length}词`,
          preferences: {
            ...DEFAULT_PRACTICE_PREFERENCES,
            scopes: ["custom_ids"],
            customWordIds: ids,
            count: ids.length,
            sortBy: "wrong_desc",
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

  const toggleInBook = async (wordId: number, inBook: boolean) => {
    setOpenMenuId(null);
    mutate((prev) =>
      prev
        ? {
            items: inBook
              ? prev.items.map((x) =>
                  x.id === wordId ? { ...x, user_stat: { ...x.user_stat, in_wrong_book: true } } : x
                )
              : prev.items.filter((x) => x.id !== wordId),
          }
        : prev
    );

    const res = await fetch("/api/user/wrong-words", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wordId, inWrongBook: inBook }),
    });
    if (res.ok) {
      invalidateCacheKeys(["wrong-words", "dashboard", "word-state-lite"]);
    } else {
      refetch();
    }
  };

  return (
    <div className="space-y-6 lexi-enter">
      {/* Header (Screen 06) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-zh text-[34px] sm:text-[40px] font-bold tracking-tight text-[var(--text-primary)]">
            错词本
          </h1>
          <p className="text-[14px] text-[var(--text-secondary)] mt-1.5 flex items-center gap-2.5">
            <span>
              共 <strong className="text-[var(--text-primary)]">{items.length}</strong> 个错词
            </span>
            <span className="text-[var(--border-strong)]" aria-hidden="true">|</span>
            <span>
              累计答错 <strong className="text-[var(--text-primary)]">{totalWrongAttempts}</strong> 次
            </span>
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2.5 shrink-0">
            <select
              value={String(reviewCountChoice)}
              onChange={(e) => {
                const v = e.target.value;
                setReviewCountChoice(v === "all" ? "all" : Number(v));
              }}
              aria-label="选择重练数量"
              className="h-11 rounded-[10px] bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3.5 text-[14px] text-[var(--text-primary)] cursor-pointer"
            >
              <option value="all">全部 {items.length} 词</option>
              {[10, 20, 25, 50].filter((n) => n < items.length).map((n) => (
                <option key={n} value={n}>
                  练前 {n} 词
                </option>
              ))}
            </select>

            <Button size="lg" loading={starting} onClick={startPracticeWrong} className="h-11 px-5">
              重练这 {effectivePracticeCount} 词
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>

      {backgroundError && <StaleBanner message={backgroundError} onRetry={refetch} />}

      {/* Filter Tabs Row + More Filters (Screen 06) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-6 text-[14.5px]">
          {PRIMARY_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                "relative pb-3 transition-colors cursor-pointer",
                filter === f.id
                  ? "font-semibold text-[var(--brand)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              {f.label}
              {filter === f.id && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--brand)] rounded-full"
                />
              )}
            </button>
          ))}
        </div>

        <div className="relative pb-2">
          <Button
            variant={EXTRA_FILTERS.some((e) => e.id === filter) ? "secondary" : "outline"}
            size="sm"
            onClick={() => setShowMoreFilters((v) => !v)}
            className="bg-[var(--bg-card)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            更多筛选
          </Button>

          {showMoreFilters && (
            <div className="absolute right-0 mt-2 w-48 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-sm py-1.5 z-30 lexi-enter">
              {EXTRA_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFilter(f.id);
                    setShowMoreFilters(false);
                  }}
                  className={cn(
                    "w-full text-left px-3.5 py-2 text-[13px] cursor-pointer transition-colors",
                    filter === f.id
                      ? "bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                      : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Wrong Words List */}
      {loading && !data ? (
        <ListPageSkeleton rows={5} />
      ) : error && !data ? (
        <PageError message={error} onRetry={refetch} />
      ) : items.length === 0 ? (
        <div className="py-12">
          <EmptyState
            title="当前筛选下没有错词"
            description="继续保持！在练习中答错的单词会自动沉淀到这里，随时可针对性重练。"
            action={
              <Button onClick={() => router.push("/practice")}>去练一组新词</Button>
            }
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[14.5px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-left text-[12.5px] font-normal text-[var(--text-tertiary)]">
                <th className="py-3 pr-3 font-normal">单词</th>
                <th className="py-3 px-2 font-normal">中文释义</th>
                <th className="py-3 px-2 font-normal">累计错误 ↓</th>
                <th className="py-3 px-2 font-normal hidden sm:table-cell">真题次数</th>
                <th className="py-3 px-2 font-normal hidden md:table-cell">最近出错</th>
                <th className="py-3 pl-2 text-right font-normal">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {items.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--bg-subtle)]/35 transition-colors">
                  <td className="py-4 pr-3">
                    <div className="inline-flex items-center gap-2">
                      <span className="font-en text-[18px] font-medium text-[var(--text-primary)]">
                        {row.word}
                      </span>
                      <PronunciationButton word={row.word} size="sm" />
                    </div>
                    <p className="font-ipa text-[12.5px] text-[var(--text-tertiary)] mt-0.5">
                      /{row.phonetic}/
                    </p>
                  </td>
                  <td className="py-4 px-2 text-[var(--text-primary)] max-w-[260px]">
                    {row.meanings}
                  </td>
                  <td className="py-4 px-2 font-semibold text-[var(--terracotta)] whitespace-nowrap tabular-nums">
                    {row.user_stat?.wrong_count ?? 0} 次
                  </td>
                  <td className="py-4 px-2 text-[var(--text-secondary)] whitespace-nowrap hidden sm:table-cell tabular-nums">
                    {row.total_frequency} 次
                  </td>
                  <td className="py-4 px-2 text-[13px] text-[var(--text-secondary)] whitespace-nowrap hidden md:table-cell">
                    {formatBeijingDateTime(row.user_stat?.last_wrong_at ?? null)}
                  </td>
                  <td className="py-4 pl-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2 relative">
                      <button
                        type="button"
                        onClick={() => openErrorHistory(row)}
                        className="inline-flex items-center gap-0.5 text-[13.5px] font-medium text-[var(--brand)] hover:underline cursor-pointer"
                      >
                        错误记录
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setOpenMenuId((cur) => (cur === row.id ? null : row.id))
                        }
                        aria-label="更多操作"
                        className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>

                      {openMenuId === row.id && (
                        <div className="absolute right-0 top-9 w-44 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-sm py-1 z-30 text-left">
                          {row.user_stat?.in_wrong_book ? (
                            <button
                              type="button"
                              onClick={() => toggleInBook(row.id, false)}
                              className="w-full px-3.5 py-2 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer text-left"
                            >
                              移出清单（保留历史）
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => toggleInBook(row.id, true)}
                              className="w-full px-3.5 py-2 text-[13px] text-[var(--brand)] hover:bg-[var(--bg-subtle)] cursor-pointer text-left"
                            >
                              重新加入错词清单
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Error History Modal */}
      {historyRow && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
          onClick={() => setHistoryRow(null)}
        >
          <div
            className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-en text-[24px] font-medium text-[var(--text-primary)]">
                  {historyRow.word}
                </h3>
                <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
                  {historyRow.meanings} · 累计错 {historyRow.user_stat?.wrong_count ?? 0} 次 / 练{" "}
                  {historyRow.user_stat?.total_attempts ?? 0} 次
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryRow(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingHistory ? (
              <div className="space-y-2 py-2">
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            ) : historyTimeline.length === 0 ? (
              <p className="text-[13px] text-[var(--text-tertiary)] text-center py-4">
                暂无详细作答记录
              </p>
            ) : (
              <div className="space-y-2">
                {historyTimeline.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-center justify-between text-[12.5px]"
                  >
                    <div>
                      <p className="text-[var(--text-tertiary)]">
                        {formatBeijingDateTime(ev.answered_at)}
                      </p>
                      {ev.user_answer && (
                        <p className="text-[var(--text-primary)] mt-0.5">作答：{ev.user_answer}</p>
                      )}
                    </div>
                    <Badge
                      variant={
                        ev.result === "correct"
                          ? "correct"
                          : ev.result === "unfamiliar"
                          ? "unfamiliar"
                          : ev.result === "hinted_correct"
                          ? "brand"
                          : "wrong"
                      }
                    >
                      {ev.result === "correct"
                        ? "独立答对"
                        : ev.result === "hinted_correct"
                        ? "提示答对"
                        : ev.result === "unfamiliar"
                        ? "不熟"
                        : "答错"}
                    </Badge>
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
