"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Info,
  LayoutGrid,
  List,
  PenLine,
  Play,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  Input,
  Badge,
  ListPageSkeleton,
  PageError,
  EmptyState,
  StaleBanner,
  Skeleton,
} from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import { invalidateCacheKeys, useCachedResource } from "@/lib/client/cache";
import {
  getStaticCorpusIndex,
  type CompactWord,
  type LiteWordStat,
  type UserWordStateLite,
} from "@/lib/client/corpus-store";
import {
  CORPUS_FREQUENCY_DISCLAIMER,
  HOMOPHONIC_DISCLAIMER,
  MASTERY_LABELS,
} from "@/lib/constants";
import { formatBeijingDateTime } from "@/lib/time";
import type { MasteryLevel, WordWithUserStat } from "@/lib/types";
import { cn } from "@/lib/utils";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const PAGE_SIZE = 50;

export default function WordbankPage() {
  const router = useRouter();
  const [corpus, setCorpus] = useState<CompactWord[] | null>(null);
  const [corpusError, setCorpusError] = useState<string | null>(null);

  const {
    data: userState,
    backgroundError,
    mutate: mutateUserState,
    refetch: refreshUserState,
  } = useCachedResource<UserWordStateLite>("word-state-lite", "/api/user/word-state-lite", {
    staleTimeMs: 30_000,
  });

  // Load versioned 3,000-word static corpus once (memory <0.1ms -> IDB <8ms -> HTTP cached)
  useEffect(() => {
    let mounted = true;
    getStaticCorpusIndex()
      .then((payload) => {
        if (mounted) {
          setCorpus(payload.words);
          setCorpusError(null);
        }
      })
      .catch((err) => {
        if (mounted) {
          setCorpusError(err instanceof Error ? err.message : "加载词库索引失败");
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Filters & view state
  const [q, setQ] = useState("");
  const [letter, setLetter] = useState("");
  const [level, setLevel] = useState("all");
  const [freqTier, setFreqTier] = useState("all");
  const [minFreq, setMinFreq] = useState("");
  const [maxFreq, setMaxFreq] = useState("");
  const [minYears, setMinYears] = useState("0");
  const [mastery, setMastery] = useState("all");
  const [favorite, setFavorite] = useState("all");
  const [unfamiliar, setUnfamiliar] = useState("all");
  const [sort, setSort] = useState("freq_desc");
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<"table" | "card" | "dictation">("table");
  const [dictationMask, setDictationMask] = useState<"zh" | "en">("zh");
  const [revealedIds, setRevealedIds] = useState<Set<number>>(new Set());

  // Multi-select for custom practice
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // On-demand detail drawer
  const [detailWordId, setDetailWordId] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<{
    word: WordWithUserStat & { frequency_rank?: number };
    stat: WordWithUserStat["user_stat"];
    timeline: Array<{
      id: string;
      question_type: string;
      user_answer: string | null;
      result: string;
      answered_at: string;
    }>;
  } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const favSet = useMemo(() => new Set(userState?.favoriteIds || []), [userState]);
  const statsMap = useMemo(() => userState?.stats || {}, [userState]);

  // Instant (<20ms) client-side filtering, searching & sorting over 3,000 words!
  const filteredWords = useMemo(() => {
    if (!corpus) return [];
    const query = q.trim().toLowerCase();
    const minY = Number(minYears) || 0;
    const minF = minFreq !== "" ? Number(minFreq) : null;
    const maxF = maxFreq !== "" ? Number(maxFreq) : null;

    const list: CompactWord[] = [];
    for (let i = 0; i < corpus.length; i++) {
      const w = corpus[i];
      if (letter && !w.w.toLowerCase().startsWith(letter)) continue;
      if (level !== "all" && w.l !== level) continue;
      if (minY > 0 && w.y < minY) continue;

      if (freqTier === "ultra_high" && w.f < 10) continue;
      if (freqTier === "high" && (w.f < 5 || w.f > 9)) continue;
      if (freqTier === "medium" && (w.f < 2 || w.f > 4)) continue;
      if (freqTier === "low" && w.f !== 1) continue;
      if (freqTier === "supplement" && w.f !== 0) continue;

      if (minF !== null && w.f < minF) continue;
      if (maxF !== null && w.f > maxF) continue;

      const st: LiteWordStat | undefined = statsMap[w.id];
      const m = st?.m || "unlearned";
      if (mastery !== "all") {
        if (mastery === "unmastered") {
          if (m === "mastered") continue;
        } else if (m !== mastery) {
          continue;
        }
      }
      if (favorite === "yes" && !favSet.has(w.id)) continue;
      if (unfamiliar === "yes" && !st?.iu) continue;

      if (query) {
        const lowerW = w.w.toLowerCase();
        const matchWord =
          lowerW.includes(query) ||
          w.m.toLowerCase().includes(query) ||
          w.fk.some((f) => f.includes(query));
        if (!matchWord) continue;
      }
      list.push(w);
    }

    // Sort
    if (sort !== "freq_desc") {
      list.sort((a, b) => {
        const sa = statsMap[a.id];
        const sb = statsMap[b.id];
        switch (sort) {
          case "years_desc":
            return b.y - a.y || b.f - a.f || a.w.localeCompare(b.w);
          case "wrong_desc":
            return (sb?.wc ?? 0) - (sa?.wc ?? 0) || b.f - a.f;
          case "accuracy_asc": {
            const accA = sa && sa.ta > 0 ? sa.cc / sa.ta : 2;
            const accB = sb && sb.ta > 0 ? sb.cc / sb.ta : 2;
            return accA - accB || (sb?.wc ?? 0) - (sa?.wc ?? 0);
          }
          case "last_studied_desc": {
            const tA = sa?.ls ? Date.parse(sa.ls) : 0;
            const tB = sb?.ls ? Date.parse(sb.ls) : 0;
            return tB - tA || b.f - a.f;
          }
          case "alpha_asc":
            return a.w.localeCompare(b.w);
          case "group_asc":
            return a.gn - b.gn || a.id - b.id;
          default:
            return a.r - b.r;
        }
      });
    }

    return list;
  }, [corpus, q, letter, level, freqTier, minFreq, maxFreq, minYears, mastery, favorite, unfamiliar, sort, statsMap, favSet]);

  const totalPages = Math.max(1, Math.ceil(filteredWords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(
    () => filteredWords.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredWords, safePage]
  );

  const activeFilterCount =
    (minYears !== "0" ? 1 : 0) +
    (mastery !== "all" ? 1 : 0) +
    (favorite !== "all" ? 1 : 0) +
    (unfamiliar !== "all" ? 1 : 0) +
    (minFreq !== "" || maxFreq !== "" ? 1 : 0) +
    (letter !== "" ? 1 : 0);

  const toggleFavorite = async (wordId: number) => {
    // Optimistic immediate UI update
    const wasFav = favSet.has(wordId);
    mutateUserState((prev) => {
      if (!prev) return prev;
      const nextIds = wasFav
        ? prev.favoriteIds.filter((id) => id !== wordId)
        : [...prev.favoriteIds, wordId];
      return { ...prev, favoriteIds: nextIds };
    });

    try {
      const res = await fetch("/api/user/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wordId }),
      });
      if (!res.ok) {
        refreshUserState();
      } else {
        invalidateCacheKeys(["favorites"]);
      }
    } catch {
      refreshUserState();
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openWordDetail = async (wordId: number) => {
    setDetailWordId(wordId);
    setDetailData(null);
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/words/${wordId}`);
      if (res.ok) {
        const data = await res.json();
        setDetailData(data);
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const resetFilters = () => {
    setQ("");
    setLetter("");
    setLevel("all");
    setFreqTier("all");
    setMinFreq("");
    setMaxFreq("");
    setMinYears("0");
    setMastery("all");
    setFavorite("all");
    setUnfamiliar("all");
    setSort("freq_desc");
    setPage(1);
  };

  if (corpusError && !corpus) {
    return (
      <PageError
        message={corpusError}
        onRetry={() => {
          setCorpusError(null);
          getStaticCorpusIndex()
            .then((p) => setCorpus(p.words))
            .catch((e) => setCorpusError(e.message));
        }}
      />
    );
  }

  if (!corpus) {
    return <ListPageSkeleton rows={8} />;
  }

  return (
    <div className="space-y-5 lexi-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            3000 词电子词库
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            默认按 2021—2025 真题频次降序 · 支持词形反查（如 took → take）与多选建练
          </p>
        </div>

        {/* View Mode Switcher */}
        <div className="inline-flex items-center rounded-xl bg-[var(--bg-subtle)] p-1 self-start shrink-0">
          {(
            [
              { id: "table", label: "词典列表", icon: List },
              { id: "card", label: "卡片", icon: LayoutGrid },
              { id: "dictation", label: "遮盖自测", icon: PenLine },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors",
                  viewMode === m.id
                    ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {backgroundError && (
        <StaleBanner message="个人学习状态同步延迟，当前显示词库与已缓存状态" onRetry={refreshUserState} />
      )}

      {/* Search & Primary Filter Bar */}
      <Card className="p-4 space-y-3">
        <div className="grid md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 relative">
            <Search className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="瞬时检索英文、部分拼写、词形(took)或中文释义..."
              className="pl-10"
            />
            {q && (
              <button
                type="button"
                onClick={() => {
                  setQ("");
                  setPage(1);
                }}
                aria-label="清空搜索"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value);
              setPage(1);
            }}
            className="md:col-span-2 h-11 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-[13px] text-[var(--text-primary)]"
          >
            <option value="all">全部等级 (3000)</option>
            <option value="A">A类 核心 (300)</option>
            <option value="B">B类 巩固 (975)</option>
            <option value="C">C类 扩展 (1500)</option>
            <option value="G">G类 基础 (225)</option>
          </select>

          <select
            value={freqTier}
            onChange={(e) => {
              setFreqTier(e.target.value);
              setPage(1);
            }}
            className="md:col-span-2 h-11 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-[13px] text-[var(--text-primary)]"
          >
            <option value="all">全部频段</option>
            <option value="ultra_high">超高频 (≥10次)</option>
            <option value="high">高频 (5—9次)</option>
            <option value="medium">中频 (2—4次)</option>
            <option value="low">低频 (1次)</option>
            <option value="supplement">补充词 (0次)</option>
          </select>

          <div className="md:col-span-3 flex gap-2">
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              className="flex-1 min-w-0 h-11 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-[13px] text-[var(--text-primary)]"
            >
              <option value="freq_desc">频次从高到低</option>
              <option value="years_desc">跨年份从多到少</option>
              <option value="wrong_desc">错次从多到少</option>
              <option value="accuracy_asc">正确率从低到高</option>
              <option value="last_studied_desc">最近学习时间</option>
              <option value="alpha_asc">字母 A—Z</option>
              <option value="group_asc">原文档分组</option>
            </select>
            <Button
              variant={showFilters || activeFilterCount > 0 ? "secondary" : "outline"}
              size="md"
              onClick={() => setShowFilters((v) => !v)}
              className="shrink-0 h-11 px-3"
            >
              <SlidersHorizontal className="h-4 w-4" />
              {activeFilterCount > 0 && (
                <span className="text-[11px] font-semibold text-[var(--brand)]">
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </div>
        </div>

        {/* Collapsible Advanced Filters & A-Z index */}
        {showFilters && (
          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <select
                value={minYears}
                onChange={(e) => {
                  setMinYears(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5 text-[var(--text-primary)]"
              >
                <option value="0">出现年份：不限</option>
                <option value="5">连续 5 年均出现</option>
                <option value="4">至少出现 4 年</option>
                <option value="3">至少出现 3 年</option>
                <option value="2">至少出现 2 年</option>
                <option value="1">至少出现 1 年</option>
              </select>

              <select
                value={mastery}
                onChange={(e) => {
                  setMastery(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5 text-[var(--text-primary)]"
              >
                <option value="all">掌握状态：全部</option>
                <option value="unlearned">未学习</option>
                <option value="unfamiliar">不熟</option>
                <option value="learning">学习中</option>
                <option value="familiar">基本掌握</option>
                <option value="mastered">已掌握</option>
                <option value="unmastered">全部未掌握</option>
              </select>

              <select
                value={favorite}
                onChange={(e) => {
                  setFavorite(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5 text-[var(--text-primary)]"
              >
                <option value="all">收藏：全部</option>
                <option value="yes">仅看已收藏</option>
              </select>

              <select
                value={unfamiliar}
                onChange={(e) => {
                  setUnfamiliar(e.target.value);
                  setPage(1);
                }}
                className="h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2.5 text-[var(--text-primary)]"
              >
                <option value="all">不熟：全部</option>
                <option value="yes">仅看不熟词</option>
              </select>

              <div className="inline-flex items-center gap-1">
                <span className="text-[var(--text-secondary)]">频次区间</span>
                <input
                  type="number"
                  min={0}
                  placeholder="最小"
                  value={minFreq}
                  onChange={(e) => {
                    setMinFreq(e.target.value);
                    setPage(1);
                  }}
                  className="w-16 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2 text-xs"
                />
                <span>-</span>
                <input
                  type="number"
                  min={0}
                  placeholder="最大"
                  value={maxFreq}
                  onChange={(e) => {
                    setMaxFreq(e.target.value);
                    setPage(1);
                  }}
                  className="w-16 h-8 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] px-2 text-xs"
                />
              </div>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-[var(--brand)] hover:underline cursor-pointer ml-auto"
                >
                  重置筛选
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setLetter("");
                  setPage(1);
                }}
                className={cn(
                  "h-7 px-2 rounded-md text-[11px] font-medium cursor-pointer",
                  letter === ""
                    ? "bg-[var(--brand)] text-white dark:text-[#0B1915]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                )}
              >
                全部
              </button>
              {LETTERS.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => {
                    setLetter(letter === ch.toLowerCase() ? "" : ch.toLowerCase());
                    setPage(1);
                  }}
                  className={cn(
                    "h-7 w-7 rounded-md text-[11px] font-en font-medium cursor-pointer",
                    letter === ch.toLowerCase()
                      ? "bg-[var(--brand)] text-white dark:text-[#0B1915]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                  )}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Dictation toggle & compact result counter */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)] pt-1">
          <span>
            匹配 <strong className="text-[var(--text-primary)]">{filteredWords.length}</strong> / 3000 词
          </span>
          {viewMode === "dictation" && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDictationMask((m) => (m === "zh" ? "en" : "zh"));
                setRevealedIds(new Set());
              }}
            >
              {dictationMask === "zh" ? "当前遮盖中文（点词核对）" : "当前遮盖英文（点词核对）"}
            </Button>
          )}
        </div>
      </Card>

      {/* Batch Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-14 lg:top-4 z-20 rounded-2xl bg-[var(--brand)] text-white dark:text-[#0B1915] px-5 py-3 flex flex-wrap items-center justify-between gap-3 shadow-md">
          <span className="text-[13px] font-medium">
            已勾选 {selectedIds.size} 个单词，可直接发起专项默写或记忆练习
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setSelectedIds(new Set())}>
              清空勾选
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="bg-white text-[#123D30] border-transparent hover:bg-white/90"
              onClick={() =>
                router.push(`/practice?ids=${Array.from(selectedIds).join(",")}`)
              }
            >
              <Play className="h-3.5 w-3.5" />
              创建自定义练习
            </Button>
          </div>
        </div>
      )}

      {/* Results Area */}
      {pageItems.length === 0 ? (
        <Card>
          <EmptyState
            title="未找到符合条件的单词"
            description="尝试调整搜索关键词或放宽词频/等级筛选条件。"
            action={
              <Button variant="outline" size="sm" onClick={resetFilters}>
                清除全部筛选
              </Button>
            }
          />
        </Card>
      ) : viewMode === "table" ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-[var(--bg-subtle)]/60 border-b border-[var(--border-subtle)] text-left text-[11px] font-medium text-[var(--text-muted)]">
                  <th className="py-3 pl-4 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="全选当前页"
                      checked={pageItems.length > 0 && pageItems.every((w) => selectedIds.has(w.id))}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds((prev) => new Set([...prev, ...pageItems.map((w) => w.id)]));
                        } else {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            pageItems.forEach((w) => next.delete(w.id));
                            return next;
                          });
                        }
                      }}
                      className="accent-[var(--brand)] cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-2">#</th>
                  <th className="py-3 px-2">单词 · 音标 · 谐音</th>
                  <th className="py-3 px-2">中文释义</th>
                  <th className="py-3 px-2">分组</th>
                  <th className="py-3 px-1.5 text-center hidden md:table-cell">21</th>
                  <th className="py-3 px-1.5 text-center hidden md:table-cell">22</th>
                  <th className="py-3 px-1.5 text-center hidden md:table-cell">23</th>
                  <th className="py-3 px-1.5 text-center hidden md:table-cell">24</th>
                  <th className="py-3 px-1.5 text-center hidden md:table-cell">25</th>
                  <th className="py-3 px-2 text-center">真题</th>
                  <th className="py-3 px-2 text-center">错次</th>
                  <th className="py-3 px-2">状态</th>
                  <th className="py-3 pr-4 pl-2 text-right">收藏</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {pageItems.map((w) => {
                  const st = statsMap[w.id];
                  const masteryKey = (st?.m ?? "unlearned") as MasteryLevel;
                  const isFav = favSet.has(w.id);
                  return (
                    <tr
                      key={w.id}
                      className="hover:bg-[var(--bg-subtle)]/40 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(w.id)}
                          onChange={() => toggleSelect(w.id)}
                          className="accent-[var(--brand)] cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-2 text-[11px] text-[var(--text-muted)] font-mono">
                        {w.r}
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openWordDetail(w.id)}
                            className="font-en text-[15px] font-semibold text-[var(--text-primary)] hover:text-[var(--brand)] cursor-pointer text-left"
                          >
                            {w.w}
                          </button>
                          <PronunciationButton word={w.w} size="sm" />
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 flex flex-wrap gap-2">
                          <span className="font-ipa text-[var(--brand)]">/{w.p}/</span>
                          <span>{w.zh}</span>
                        </div>
                      </td>
                      <td className="py-3 px-2 max-w-[230px] text-[var(--text-primary)]">
                        {w.m}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <Badge>{w.g}</Badge>
                      </td>
                      <td className="py-3 px-1.5 text-center text-[11px] text-[var(--text-muted)] hidden md:table-cell">
                        {w.f21}
                      </td>
                      <td className="py-3 px-1.5 text-center text-[11px] text-[var(--text-muted)] hidden md:table-cell">
                        {w.f22}
                      </td>
                      <td className="py-3 px-1.5 text-center text-[11px] text-[var(--text-muted)] hidden md:table-cell">
                        {w.f23}
                      </td>
                      <td className="py-3 px-1.5 text-center text-[11px] text-[var(--text-muted)] hidden md:table-cell">
                        {w.f24}
                      </td>
                      <td className="py-3 px-1.5 text-center text-[11px] text-[var(--text-muted)] hidden md:table-cell">
                        {w.f25}
                      </td>
                      <td className="py-3 px-2 text-center font-semibold text-[var(--brand)]">
                        {w.f}
                      </td>
                      <td className="py-3 px-2 text-center text-[12px] font-medium text-[var(--wrong)]">
                        {st?.wc ?? 0}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium",
                            MASTERY_LABELS[masteryKey]?.color
                          )}
                        >
                          {MASTERY_LABELS[masteryKey]?.label || masteryKey}
                        </span>
                      </td>
                      <td className="py-3 pr-4 pl-2 text-right">
                        <button
                          type="button"
                          onClick={() => toggleFavorite(w.id)}
                          aria-label="收藏"
                          className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
                        >
                          <Star
                            className={cn(
                              "h-4 w-4 transition-colors",
                              isFav
                                ? "text-[var(--favorite)] fill-current"
                                : "text-[var(--text-muted)]"
                            )}
                          />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {pageItems.map((w) => {
            const revealed = viewMode === "card" || revealedIds.has(w.id);
            const st = statsMap[w.id];
            const masteryKey = (st?.m ?? "unlearned") as MasteryLevel;
            const isFav = favSet.has(w.id);
            return (
              <Card key={w.id} className="p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(w.id)}
                        onChange={() => toggleSelect(w.id)}
                        className="accent-[var(--brand)] cursor-pointer"
                      />
                      <Badge>{w.g}</Badge>
                      <Badge variant="brand">真题 {w.f} 次</Badge>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFavorite(w.id)}
                      className="cursor-pointer p-1"
                    >
                      <Star
                        className={cn(
                          "h-4 w-4",
                          isFav
                            ? "text-[var(--favorite)] fill-current"
                            : "text-[var(--text-muted)]"
                        )}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {viewMode === "dictation" && dictationMask === "en" && !revealed ? (
                      <span className="text-[13px] text-[var(--text-muted)] italic">[英文已遮盖]</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openWordDetail(w.id)}
                        className="font-en text-xl font-semibold text-[var(--text-primary)] hover:text-[var(--brand)] cursor-pointer text-left"
                      >
                        {w.w}
                      </button>
                    )}
                    <PronunciationButton word={w.w} size="sm" />
                  </div>

                  {revealed && (
                    <p className="font-ipa text-[12px] text-[var(--brand)]">
                      /{w.p}/ · <span className="text-[var(--text-secondary)]">{w.zh}</span>
                    </p>
                  )}

                  {viewMode === "dictation" && dictationMask === "zh" && !revealed ? (
                    <p className="text-[13px] text-[var(--text-muted)] italic py-1">[中文释义已遮盖]</p>
                  ) : (
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">{w.m}</p>
                  )}
                </div>

                <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px]">
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-md font-medium",
                      MASTERY_LABELS[masteryKey]?.color
                    )}
                  >
                    {MASTERY_LABELS[masteryKey]?.label}
                  </span>
                  {viewMode === "dictation" ? (
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(w.id)) next.delete(w.id);
                          else next.add(w.id);
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1 text-[var(--brand)] font-medium cursor-pointer"
                    >
                      {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {revealed ? "隐藏" : "核对答案"}
                    </button>
                  ) : (
                    <span className="text-[var(--text-muted)] font-mono">
                      21-25: {w.f21}/{w.f22}/{w.f23}/{w.f24}/{w.f25}
                    </span>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-[12px] text-[var(--text-secondary)]">
          共 <strong className="text-[var(--text-primary)]">{filteredWords.length}</strong> 词 · 第{" "}
          {safePage} / {totalPages} 页
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
            上一页
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            下一页
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Quiet Frequency Disclaimer Footer */}
      <div className="rounded-xl bg-[var(--bg-subtle)]/70 px-4 py-3 text-[12px] text-[var(--text-secondary)] flex items-start gap-2 leading-relaxed">
        <Info className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
        <span>{CORPUS_FREQUENCY_DISCLAIMER}</span>
      </div>

      {/* Word Detail & Learning Timeline Modal */}
      {detailWordId !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setDetailWordId(null)}
        >
          <Card
            className="w-full max-w-lg max-h-[85vh] overflow-y-auto p-6 space-y-4 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                单词详情与作答时间线
              </span>
              <button
                type="button"
                onClick={() => setDetailWordId(null)}
                className="p-1 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingDetail || !detailData ? (
              <div className="space-y-3 py-4">
                <Skeleton className="h-8 w-40" />
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-en text-2xl font-bold text-[var(--text-primary)]">
                      {detailData.word.word}
                    </h3>
                    <p className="font-ipa text-[13px] text-[var(--brand)] mt-0.5">
                      /{detailData.word.phonetic}/ · 谐音：{detailData.word.chinese_pronunciation}
                    </p>
                  </div>
                  <PronunciationButton word={detailData.word.word} size="md" showControls />
                </div>

                <p className="text-[15px] font-medium text-[var(--text-primary)]">
                  {detailData.word.meanings}
                </p>

                <div className="grid grid-cols-6 gap-1.5 text-center rounded-xl bg-[var(--bg-subtle)] p-3 text-[12px]">
                  {[
                    ["2021", detailData.word.frequency_2021],
                    ["2022", detailData.word.frequency_2022],
                    ["2023", detailData.word.frequency_2023],
                    ["2024", detailData.word.frequency_2024],
                    ["2025", detailData.word.frequency_2025],
                    ["合计", detailData.word.total_frequency],
                  ].map(([yr, cnt]) => (
                    <div key={String(yr)}>
                      <p className="text-[11px] text-[var(--text-muted)]">{yr}</p>
                      <p className="font-semibold text-[var(--text-primary)] mt-0.5">{cnt}</p>
                    </div>
                  ))}
                </div>

                <div className="text-[12px] text-[var(--text-secondary)] space-y-1.5">
                  <p>
                    分组：{detailData.word.original_group}（{detailData.word.group_title}）· 单选{" "}
                    {detailData.word.single_choice_frequency} / 阅读 {detailData.word.reading_frequency} / 选词{" "}
                    {detailData.word.cloze_frequency}
                  </p>
                  {Object.keys(detailData.word.word_forms || {}).length > 0 && (
                    <p>
                      真题词形：
                      {Object.entries(detailData.word.word_forms)
                        .map(([k, v]) => `${k} × ${v}`)
                        .join("，")}
                    </p>
                  )}
                  {detailData.word.phrases?.length > 0 && (
                    <p className="text-[var(--brand)]">
                      固定搭配：{detailData.word.phrases.join(" · ")}
                    </p>
                  )}
                  {detailData.word.example_sentence && (
                    <p className="italic">例句：{detailData.word.example_sentence}</p>
                  )}
                  <p className="text-[11px] text-[var(--text-muted)]">{HOMOPHONIC_DISCLAIMER}</p>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-[var(--text-primary)]">我的历史作答</span>
                    {detailData.stat && (
                      <span className="text-[var(--text-secondary)]">
                        练 {detailData.stat.total_attempts} · 错 {detailData.stat.wrong_count} · 不熟{" "}
                        {detailData.stat.unfamiliar_count}
                      </span>
                    )}
                  </div>
                  {detailData.timeline.length === 0 ? (
                    <p className="text-[12px] text-[var(--text-muted)] py-3 text-center">
                      还没有练习过这个单词
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {detailData.timeline.map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 flex items-center justify-between text-[12px]"
                        >
                          <div>
                            <p className="text-[var(--text-muted)]">
                              {formatBeijingDateTime(ev.answered_at)}
                            </p>
                            {ev.user_answer && (
                              <p className="text-[var(--text-primary)]">作答：{ev.user_answer}</p>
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
          </Card>
        </div>
      )}
    </div>
  );
}
