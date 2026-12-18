"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Play,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import {
  Button,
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

  // Top sub-tabs: 全部 / 不熟 / 收藏
  const [collectionTab, setCollectionTab] = useState<"all" | "unfamiliar" | "favorites">("all");
  const [q, setQ] = useState("");
  const [letter, setLetter] = useState("");
  const [level, setLevel] = useState("all");
  const [freqTier, setFreqTier] = useState("all");
  const [minYears, setMinYears] = useState("0");
  const [mastery, setMastery] = useState("all");
  const [sort, setSort] = useState("freq_desc");
  const [showYearlyFreq, setShowYearlyFreq] = useState(false);
  const [pageSize, setPageSize] = useState(25);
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

  const filteredWords = useMemo(() => {
    if (!corpus) return [];
    const query = q.trim().toLowerCase();
    const minY = Number(minYears) || 0;

    const list: CompactWord[] = [];
    for (let i = 0; i < corpus.length; i++) {
      const w = corpus[i];
      const st: LiteWordStat | undefined = statsMap[w.id];

      if (collectionTab === "unfamiliar" && !st?.iu) continue;
      if (collectionTab === "favorites" && !favSet.has(w.id)) continue;

      if (letter && !w.w.toLowerCase().startsWith(letter)) continue;
      if (level !== "all" && w.l !== level) continue;
      if (minY > 0 && w.y < minY) continue;

      if (freqTier === "ultra_high" && w.f < 10) continue;
      if (freqTier === "high" && (w.f < 5 || w.f > 9)) continue;
      if (freqTier === "medium" && (w.f < 2 || w.f > 4)) continue;
      if (freqTier === "low" && w.f !== 1) continue;
      if (freqTier === "supplement" && w.f !== 0) continue;

      const m = st?.m || "unlearned";
      if (mastery !== "all") {
        if (mastery === "unmastered") {
          if (m === "mastered") continue;
        } else if (m !== mastery) {
          continue;
        }
      }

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
  }, [corpus, collectionTab, q, letter, level, freqTier, minYears, mastery, sort, statsMap, favSet]);

  const totalPages = Math.max(1, Math.ceil(filteredWords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(
    () => filteredWords.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredWords, safePage, pageSize]
  );

  const activeFilterCount =
    (level !== "all" ? 1 : 0) +
    (freqTier !== "all" ? 1 : 0) +
    (minYears !== "0" ? 1 : 0) +
    (mastery !== "all" ? 1 : 0) +
    (letter !== "" ? 1 : 0);

  const toggleFavorite = async (wordId: number) => {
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
    setMinYears("0");
    setMastery("all");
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

  if (!corpus) return <ListPageSkeleton rows={8} />;

  return (
    <div className="space-y-6 lexi-enter">
      {/* Header Row (Screen 05) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="font-serif-zh text-[34px] sm:text-[40px] font-bold tracking-tight text-[var(--text-primary)]">
            全部词库
          </h1>
          <span className="text-[15px] text-[var(--text-secondary)] tabular-nums">
            {filteredWords.length.toLocaleString()} 词
          </span>
        </div>

        {/* View Mode Switcher: 列表 | 卡片 | 遮盖自测 */}
        <div className="inline-flex items-center rounded-xl bg-[var(--bg-subtle)] p-1 self-start shrink-0">
          {(
            [
              { id: "table", label: "列表", icon: List },
              { id: "card", label: "卡片", icon: LayoutGrid },
              { id: "dictation", label: "遮盖自测", icon: Eye },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap cursor-pointer transition-colors",
                  viewMode === m.id
                    ? "bg-[var(--bg-card)] text-[var(--brand)] shadow-xs"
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

      {/* Sub-Tabs: 全部 / 不熟 / 收藏 */}
      <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] text-[14.5px]">
        {(
          [
            { id: "all", label: "全部" },
            { id: "unfamiliar", label: "不熟" },
            { id: "favorites", label: "收藏" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setCollectionTab(t.id);
              setPage(1);
            }}
            className={cn(
              "relative pb-2.5 transition-colors cursor-pointer",
              collectionTab === t.id
                ? "font-semibold text-[var(--brand)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            {t.label}
            {collectionTab === t.id && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--brand)] rounded-full"
              />
            )}
          </button>
        ))}
      </div>

      {backgroundError && (
        <StaleBanner message="个人学习状态同步延迟，当前显示词库与已缓存状态" onRetry={refreshUserState} />
      )}

      {/* Single-Row Search, Filter, Sort & Yearly Toggle (Screen 05) */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="h-4 w-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="查单词、词形或中文释义"
            className="pl-10 h-10 bg-[var(--bg-card)]"
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                setPage(1);
              }}
              aria-label="清空搜索"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Button
          variant={showFilters || activeFilterCount > 0 ? "secondary" : "outline"}
          size="sm"
          onClick={() => setShowFilters((v) => !v)}
          className="h-10 px-3.5 bg-[var(--bg-card)]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          筛选
          {activeFilterCount > 0 && (
            <span className="ml-0.5 text-[11px] font-semibold text-[var(--brand)]">
              ({activeFilterCount})
            </span>
          )}
        </Button>

        <div className="relative inline-flex items-center">
          <ArrowDownWideNarrow className="h-3.5 w-3.5 text-[var(--text-secondary)] absolute left-3 pointer-events-none" />
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-[10px] bg-[var(--bg-card)] border border-[var(--border-subtle)] pl-8 pr-3 text-[13px] text-[var(--text-primary)] cursor-pointer"
          >
            <option value="freq_desc">词频从高到低</option>
            <option value="years_desc">跨年份从多到少</option>
            <option value="wrong_desc">错次从多到少</option>
            <option value="accuracy_asc">正确率从低到高</option>
            <option value="last_studied_desc">最近学习时间</option>
            <option value="alpha_asc">字母 A—Z</option>
            <option value="group_asc">原文档分组</option>
          </select>
        </div>

        {viewMode === "dictation" && (
          <Button
            variant="outline"
            size="sm"
            className="h-10 bg-[var(--bg-card)]"
            onClick={() => {
              setDictationMask((m) => (m === "zh" ? "en" : "zh"));
              setRevealedIds(new Set());
            }}
          >
            {dictationMask === "zh" ? "遮盖中文" : "遮盖英文"}
          </Button>
        )}

        {/* Yearly Frequency Switch (Screen 05 right side) */}
        {viewMode === "table" && (
          <label className="hidden md:inline-flex items-center gap-2 ml-auto text-[13px] text-[var(--text-secondary)] cursor-pointer select-none">
            <button
              type="button"
              role="switch"
              aria-checked={showYearlyFreq}
              onClick={() => setShowYearlyFreq((v) => !v)}
              className={cn(
                "relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer",
                showYearlyFreq ? "bg-[var(--brand)]" : "bg-[var(--border-strong)]"
              )}
            >
              <span
                className={cn(
                  "inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform",
                  showYearlyFreq ? "translate-x-[18px]" : "translate-x-[3px]"
                )}
              />
            </button>
            <span>分年词频</span>
          </label>
        )}
      </div>

      {/* Collapsible Filter Panel */}
      {showFilters && (
        <div className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-4 space-y-3 lexi-enter">
          <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
            <select
              value={level}
              onChange={(e) => {
                setLevel(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg bg-[var(--bg-page)] border border-[var(--border-subtle)] px-2.5"
            >
              <option value="all">等级：全部</option>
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
              className="h-9 rounded-lg bg-[var(--bg-page)] border border-[var(--border-subtle)] px-2.5"
            >
              <option value="all">频段：全部</option>
              <option value="ultra_high">超高频 (≥10次)</option>
              <option value="high">高频 (5—9次)</option>
              <option value="medium">中频 (2—4次)</option>
              <option value="low">低频 (1次)</option>
              <option value="supplement">补充词 (0次)</option>
            </select>

            <select
              value={minYears}
              onChange={(e) => {
                setMinYears(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg bg-[var(--bg-page)] border border-[var(--border-subtle)] px-2.5"
            >
              <option value="0">出现年份：不限</option>
              <option value="5">连续 5 年均出现</option>
              <option value="4">至少 4 年</option>
              <option value="3">至少 3 年</option>
              <option value="2">至少 2 年</option>
              <option value="1">至少 1 年</option>
            </select>

            <select
              value={mastery}
              onChange={(e) => {
                setMastery(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg bg-[var(--bg-page)] border border-[var(--border-subtle)] px-2.5"
            >
              <option value="all">状态：全部</option>
              <option value="unlearned">未学习</option>
              <option value="unfamiliar">不熟</option>
              <option value="learning">学习中</option>
              <option value="familiar">基本掌握</option>
              <option value="mastered">已掌握</option>
              <option value="unmastered">全部未掌握</option>
            </select>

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

          <div className="flex flex-wrap items-center gap-1 pt-1">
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

      {/* Batch Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-18 z-20 rounded-xl bg-[var(--brand)] text-white dark:text-[#0B1915] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13.5px] font-medium">
            已勾选 {selectedIds.size} 个单词，可直接发起专项练习
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setSelectedIds(new Set())}>
              清空
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="bg-white text-[#172F2B] border-transparent hover:bg-white/90"
              onClick={() =>
                router.push(`/practice?ids=${Array.from(selectedIds).join(",")}`)
              }
            >
              <Play className="h-3.5 w-3.5" />
              练这 {selectedIds.size} 词
            </Button>
          </div>
        </div>
      )}

      {/* Results Area */}
      {pageItems.length === 0 ? (
        <div className="py-12 border-t border-[var(--border-subtle)]">
          <EmptyState
            title={
              collectionTab === "unfamiliar"
                ? "暂无不熟词汇"
                : collectionTab === "favorites"
                ? "还没有收藏单词"
                : "未找到符合条件的单词"
            }
            description={
              collectionTab === "unfamiliar"
                ? "在练习中遇到拿不准的词，点击「不熟」会自动收入这里。"
                : collectionTab === "favorites"
                ? "在词库或练习中点击星标即可收藏重点词。"
                : "尝试调整搜索关键词或放宽筛选条件。"
            }
            action={
              collectionTab === "unfamiliar" ? (
                <Button onClick={() => router.push("/practice")}>去练一组</Button>
              ) : collectionTab === "favorites" ? (
                <Button variant="outline" onClick={() => setCollectionTab("all")}>
                  去词库挑词
                </Button>
              ) : (
                <Button variant="outline" onClick={resetFilters}>
                  清除筛选
                </Button>
              )
            }
          />
        </div>
      ) : viewMode === "table" ? (
        <div>
          {/* Desktop Clean Editorial Hairline Table (Screen 05) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-[14.5px]">
              <thead>
                <tr className="border-y border-[var(--border-subtle)] text-left text-[12.5px] font-normal text-[var(--text-tertiary)]">
                  <th className="py-3 pr-3 w-8">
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
                  <th className="py-3 px-2 font-normal">单词</th>
                  <th className="py-3 px-2 font-normal">音标</th>
                  <th className="py-3 px-2 font-normal">中文释义</th>
                  {showYearlyFreq && (
                    <>
                      <th className="py-3 px-1.5 text-center font-normal">21</th>
                      <th className="py-3 px-1.5 text-center font-normal">22</th>
                      <th className="py-3 px-1.5 text-center font-normal">23</th>
                      <th className="py-3 px-1.5 text-center font-normal">24</th>
                      <th className="py-3 px-1.5 text-center font-normal">25</th>
                    </>
                  )}
                  <th className="py-3 px-2 text-right font-normal">真题次数 ↓</th>
                  <th className="py-3 px-4 font-normal">学习状态</th>
                  <th className="py-3 pl-2 text-right font-normal w-20" />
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
                      className="group hover:bg-[var(--bg-subtle)]/40 transition-colors"
                    >
                      <td className="py-4 pr-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(w.id)}
                          onChange={() => toggleSelect(w.id)}
                          className="accent-[var(--brand)] cursor-pointer"
                        />
                      </td>
                      <td className="py-4 px-2 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openWordDetail(w.id)}
                            className="font-en text-[18px] font-medium text-[var(--text-primary)] hover:text-[var(--brand)] cursor-pointer text-left"
                          >
                            {w.w}
                          </button>
                          <PronunciationButton word={w.w} size="sm" />
                        </div>
                      </td>
                      <td className="py-4 px-2 font-ipa text-[13.5px] text-[var(--text-secondary)] whitespace-nowrap">
                        /{w.p}/
                      </td>
                      <td className="py-4 px-2 text-[var(--text-primary)] max-w-[320px]">
                        {w.m}
                      </td>
                      {showYearlyFreq && (
                        <>
                          <td className="py-4 px-1.5 text-center text-[12px] text-[var(--text-tertiary)] tabular-nums">{w.f21}</td>
                          <td className="py-4 px-1.5 text-center text-[12px] text-[var(--text-tertiary)] tabular-nums">{w.f22}</td>
                          <td className="py-4 px-1.5 text-center text-[12px] text-[var(--text-tertiary)] tabular-nums">{w.f23}</td>
                          <td className="py-4 px-1.5 text-center text-[12px] text-[var(--text-tertiary)] tabular-nums">{w.f24}</td>
                          <td className="py-4 px-1.5 text-center text-[12px] text-[var(--text-tertiary)] tabular-nums">{w.f25}</td>
                        </>
                      )}
                      <td className="py-4 px-2 text-right font-semibold text-[var(--brand)] tabular-nums">
                        {w.f}
                      </td>
                      <td className="py-4 px-4 text-[13.5px] text-[var(--text-secondary)] whitespace-nowrap">
                        {MASTERY_LABELS[masteryKey]?.label || masteryKey}
                      </td>
                      <td className="py-4 pl-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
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
                                  : "text-[var(--text-tertiary)]"
                              )}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => openWordDetail(w.id)}
                            aria-label="查看详情"
                            className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--brand)] cursor-pointer"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile 2-line Word Rows (Zero horizontal scroll!) */}
          <div className="md:hidden divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
            {pageItems.map((w) => {
              const st = statsMap[w.id];
              const masteryKey = (st?.m ?? "unlearned") as MasteryLevel;
              const isFav = favSet.has(w.id);
              return (
                <div key={w.id} className="py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openWordDetail(w.id)}
                        className="font-en text-[18px] font-medium text-[var(--text-primary)]"
                      >
                        {w.w}
                      </button>
                      <PronunciationButton word={w.w} size="sm" />
                      <span className="font-ipa text-[12px] text-[var(--text-tertiary)]">
                        /{w.p}/
                      </span>
                    </div>
                    <p className="text-[14px] text-[var(--text-primary)]">{w.m}</p>
                    <p className="text-[12px] text-[var(--text-tertiary)]">
                      真题 <strong className="text-[var(--brand)]">{w.f}</strong> 次 ·{" "}
                      {MASTERY_LABELS[masteryKey]?.label}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(w.id)}
                    aria-label="收藏"
                    className="p-2 text-[var(--text-tertiary)]"
                  >
                    <Star
                      className={cn(
                        "h-4 w-4",
                        isFav && "text-[var(--favorite)] fill-current"
                      )}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Card & Dictation Modes */
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {pageItems.map((w) => {
            const revealed = viewMode === "card" || revealedIds.has(w.id);
            const st = statsMap[w.id];
            const masteryKey = (st?.m ?? "unlearned") as MasteryLevel;
            const isFav = favSet.has(w.id);
            return (
              <div
                key={w.id}
                className="rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(w.id)}
                        onChange={() => toggleSelect(w.id)}
                        className="accent-[var(--brand)] cursor-pointer"
                      />
                      <span>{w.g}</span>
                      <span>·</span>
                      <span className="text-[var(--brand)] font-medium">真题 {w.f} 次</span>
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
                            : "text-[var(--text-tertiary)]"
                        )}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    {viewMode === "dictation" && dictationMask === "en" && !revealed ? (
                      <span className="text-[13px] text-[var(--text-tertiary)] italic">[英文已遮盖]</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openWordDetail(w.id)}
                        className="font-en text-[22px] font-medium text-[var(--text-primary)] hover:text-[var(--brand)] cursor-pointer text-left"
                      >
                        {w.w}
                      </button>
                    )}
                    <PronunciationButton word={w.w} size="sm" />
                  </div>

                  {revealed && (
                    <p className="font-ipa text-[12.5px] text-[var(--text-secondary)]">/{w.p}/</p>
                  )}

                  {viewMode === "dictation" && dictationMask === "zh" && !revealed ? (
                    <p className="text-[13.5px] text-[var(--text-tertiary)] italic py-1">[中文释义已遮盖]</p>
                  ) : (
                    <p className="text-[14px] text-[var(--text-primary)]">{w.m}</p>
                  )}
                </div>

                <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
                  <span>{MASTERY_LABELS[masteryKey]?.label}</span>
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
                    <button
                      type="button"
                      onClick={() => openWordDetail(w.id)}
                      className="text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      详情
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quiet Editorial Pagination & Disclaimer Footer (Screen 05) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-[13px] text-[var(--text-secondary)]">
        <span title={CORPUS_FREQUENCY_DISCLAIMER}>
          词频统计范围 2021—2025 年真题样本
        </span>

        <div className="flex items-center gap-4">
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="bg-transparent text-[13px] text-[var(--text-secondary)] cursor-pointer"
          >
            <option value={25}>每页 25 词</option>
            <option value={50}>每页 50 词</option>
            <option value={100}>每页 100 词</option>
          </select>

          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] disabled:opacity-35 cursor-pointer"
              aria-label="上一页"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums">
              第 {safePage} / {totalPages} 页
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] disabled:opacity-35 cursor-pointer"
              aria-label="下一页"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Word Detail Side Drawer / Modal */}
      {detailWordId !== null && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setDetailWordId(null)}
        >
          <div
            className="w-full sm:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] text-[var(--text-tertiary)]">
                单词详情与作答记录
              </span>
              <button
                type="button"
                onClick={() => setDetailWordId(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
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
                    <h3 className="font-en text-[28px] font-medium text-[var(--text-primary)]">
                      {detailData.word.word}
                    </h3>
                    <p className="font-ipa text-[13.5px] text-[var(--text-secondary)] mt-0.5">
                      /{detailData.word.phonetic}/ · 谐音：{detailData.word.chinese_pronunciation}
                    </p>
                  </div>
                  <PronunciationButton word={detailData.word.word} size="md" showControls />
                </div>

                <p className="text-[16px] font-medium text-[var(--text-primary)]">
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
                      <p className="text-[11px] text-[var(--text-tertiary)]">{yr}</p>
                      <p className="font-semibold text-[var(--text-primary)] mt-0.5 tabular-nums">
                        {cnt}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="text-[12.5px] text-[var(--text-secondary)] space-y-1.5">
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
                    <p className="font-en italic">例句：{detailData.word.example_sentence}</p>
                  )}
                  <p className="text-[11.5px] text-[var(--text-tertiary)]">{HOMOPHONIC_DISCLAIMER}</p>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between text-[12.5px]">
                    <span className="font-semibold text-[var(--text-primary)]">我的历史作答</span>
                    {detailData.stat && (
                      <span className="text-[var(--text-secondary)]">
                        练 {detailData.stat.total_attempts} · 错 {detailData.stat.wrong_count} · 不熟{" "}
                        {detailData.stat.unfamiliar_count}
                      </span>
                    )}
                  </div>
                  {detailData.timeline.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--text-tertiary)] py-3 text-center">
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
                            <p className="text-[var(--text-tertiary)]">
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
          </div>
        </div>
      )}
    </div>
  );
}
