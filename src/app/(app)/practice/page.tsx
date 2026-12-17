"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Play,
  SlidersHorizontal,
} from "lucide-react";
import { Button, Input, Badge, Skeleton } from "@/components/ui/primitives";
import {
  setPreloadedSession,
  useCachedResource,
} from "@/lib/client/cache";
import {
  computeLocalPracticeCount,
  getStaticCorpusIndex,
  type CompactWord,
  type UserWordStateLite,
} from "@/lib/client/corpus-store";
import { DEFAULT_PRACTICE_PREFERENCES, MODE_LABELS } from "@/lib/constants";
import type {
  MixRatioPreset,
  PracticeMode,
  PracticePreferences,
  PracticeScope,
  PracticeSortBy,
} from "@/lib/types";
import { cn } from "@/lib/utils";

const PRIMARY_SCOPES: Array<{ id: PracticeScope; label: string; desc: string }> = [
  { id: "high_freq", label: "高频词汇", desc: "真题 ≥ 5 次" },
  { id: "low_freq", label: "低频词汇", desc: "真题 1 次" },
  { id: "high_low_mix", label: "高低频混合", desc: "按比例智能配比" },
  { id: "all", label: "全部 3000 词", desc: "完整考纲词库" },
  { id: "wrong_words", label: "错词强化", desc: "历史答错词" },
  { id: "unfamiliar", label: "不熟词强化", desc: "主动标记不熟" },
];

const ADVANCED_SCOPES: Array<{ id: PracticeScope; label: string; desc: string; group: "freq" | "level" | "personal" }> = [
  { id: "ultra_high", label: "超高频词", desc: "≥ 10 次", group: "freq" },
  { id: "medium_freq", label: "中频词", desc: "2—4 次", group: "freq" },
  { id: "supplement", label: "补充词", desc: "0 次", group: "freq" },
  { id: "full_band_mix", label: "全频段混合", desc: "高/中/低/补充", group: "freq" },
  { id: "custom_freq", label: "自定义词频区间", desc: "自设次数范围", group: "freq" },
  { id: "level_A", label: "A类 · 核心必背", desc: "300 词", group: "level" },
  { id: "level_B", label: "B类 · 真题巩固", desc: "975 词", group: "level" },
  { id: "level_C", label: "C类 · 扩展阅读", desc: "1500 词", group: "level" },
  { id: "level_G", label: "G类 · 基础自查", desc: "225 词", group: "level" },
  { id: "due_review", label: "今日待复习", desc: "间隔复习到期", group: "personal" },
  { id: "favorites", label: "我的收藏", desc: "星标收藏词", group: "personal" },
  { id: "unlearned", label: "尚未学习", desc: "全新未背词汇", group: "personal" },
  { id: "learned_unmastered", label: "已学未掌握", desc: "巩固冲刺", group: "personal" },
];

const PRIMARY_COUNTS = [10, 20, 30, 50, 100];

const SORT_OPTIONS: Array<{ id: PracticeSortBy; label: string }> = [
  { id: "smart", label: "智能推荐（高频 + 易错 + 到期优先）" },
  { id: "random", label: "完全随机" },
  { id: "freq_desc", label: "按真题词频从高到低" },
  { id: "freq_asc", label: "按真题词频从低到高" },
  { id: "wrong_desc", label: "按历史错误次数从高到低" },
  { id: "mastery_asc", label: "按掌握程度从低到高" },
  { id: "alpha_asc", label: "按字母顺序 A—Z" },
];

function PracticeSetupInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const { data: userState } = useCachedResource<UserWordStateLite>(
    "word-state-lite",
    "/api/user/word-state-lite",
    { staleTimeMs: 45_000 }
  );

  const [corpusWords, setCorpusWords] = useState<CompactWord[] | null>(null);
  const [prefs, setPrefs] = useState<PracticePreferences>(DEFAULT_PRACTICE_PREFERENCES);
  const [hydratedPrefs, setHydratedPrefs] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showCustomCount, setShowCustomCount] = useState(false);
  const [customCountInput, setCustomCountInput] = useState("25");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load versioned static 3,000-word index from IndexedDB/memory (<8ms)
  useEffect(() => {
    let active = true;
    void getStaticCorpusIndex()
      .then((c) => {
        if (active) setCorpusWords(c.words);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Hydrate saved user preferences + URL presets once (never blocks page rendering!)
  useEffect(() => {
    if (hydratedPrefs && !searchParams.toString()) return;
    let base: PracticePreferences = {
      ...DEFAULT_PRACTICE_PREFERENCES,
      ...(userState?.settings?.practice_preferences || {}),
    };

    const preset = searchParams.get("preset");
    const idsParam = searchParams.get("ids");
    const modeParam = searchParams.get("mode") as PracticeMode | null;

    if (modeParam && modeParam in MODE_LABELS) {
      base.mode = modeParam;
    }
    if (idsParam) {
      const ids = idsParam
        .split(",")
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);
      if (ids.length > 0) {
        base = { ...base, scopes: ["custom_ids"], customWordIds: ids, count: ids.length };
      }
    } else if (preset === "high_freq") {
      base = { ...base, scopes: ["ultra_high", "high_freq"], sortBy: "freq_desc" };
    } else if (preset === "wrong") {
      base = { ...base, scopes: ["wrong_words"], sortBy: "wrong_desc" };
    } else if (preset === "unfamiliar") {
      base = { ...base, scopes: ["unfamiliar"], sortBy: "smart" };
    } else if (preset === "review") {
      base = { ...base, scopes: ["due_review"], sortBy: "smart" };
    } else if (preset === "random") {
      base = { ...base, scopes: ["all"], mode: "mixed", sortBy: "random", count: 25 };
    }

    setPrefs(base);
    setCustomCountInput(String(base.count));
    if (!PRIMARY_COUNTS.includes(base.count)) {
      setShowCustomCount(true);
    }
    // Auto-open advanced drawer only if user selected an advanced scope
    const hasAdvancedScope = base.scopes.some((s) =>
      ADVANCED_SCOPES.some((a) => a.id === s)
    );
    if (hasAdvancedScope) setShowAdvanced(true);
    if (userState) setHydratedPrefs(true);
  }, [userState, searchParams, hydratedPrefs]);

  // INSTANT (<5ms!) local available-word count — zero network requests, zero "计算中..." stall!
  const localCount = useMemo(() => {
    if (!corpusWords) return null;
    // "high_freq" quick button in simplified UI covers >= 5 (ultra_high + high_freq) when clicked cleanly
    return computeLocalPracticeCount(corpusWords, userState ?? null, prefs);
  }, [corpusWords, userState, prefs]);

  const availableCount = localCount?.availableCount ?? null;
  const breakdown = localCount?.breakdown ?? null;

  const toggleScope = (scopeId: PracticeScope) => {
    setPrefs((prev) => {
      if (scopeId === "all") {
        return { ...prev, scopes: ["all"], customWordIds: undefined };
      }
      if (scopeId === "high_freq") {
        const hasHigh =
          prev.scopes.includes("high_freq") || prev.scopes.includes("ultra_high");
        const rest = prev.scopes.filter(
          (s) => s !== "all" && s !== "custom_ids" && s !== "high_freq" && s !== "ultra_high"
        );
        const next: PracticeScope[] = hasHigh
          ? rest
          : [...rest, "ultra_high", "high_freq"];
        return {
          ...prev,
          scopes: next.length > 0 ? next : ["all"],
          customWordIds: undefined,
        };
      }
      const withoutSpecial: PracticeScope[] = prev.scopes.filter(
        (s) => s !== "all" && s !== "custom_ids"
      );
      const exists = withoutSpecial.includes(scopeId);
      const next: PracticeScope[] = exists
        ? withoutSpecial.filter((s) => s !== scopeId)
        : [...withoutSpecial, scopeId];
      return {
        ...prev,
        scopes: next.length > 0 ? next : ["all"],
        customWordIds: undefined,
      };
    });
  };

  const isPrimaryScopeActive = (id: PracticeScope) => {
    if (id === "high_freq") {
      return prefs.scopes.includes("high_freq") && prefs.scopes.includes("ultra_high");
    }
    return prefs.scopes.includes(id);
  };

  const showMixRatio = useMemo(
    () => prefs.scopes.includes("high_low_mix") || prefs.scopes.includes("full_band_mix"),
    [prefs.scopes]
  );

  const countExceedsAvailable =
    availableCount !== null && availableCount > 0 && prefs.count > availableCount;

  const handleStartPractice = async () => {
    setError(null);
    if (availableCount === 0) {
      setError("当前筛选条件下没有可练习单词，请调整词汇范围。");
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preferences: prefs,
          savePreferences: !prefs.scopes.includes("custom_ids"),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "创建练习失败");
        return;
      }

      // Hand off preloaded session & items directly -> Practice Room opens in 0ms!
      if (data.session && Array.isArray(data.items)) {
        setPreloadedSession(data.sessionId, {
          session: data.session,
          items: data.items,
        });
      }
      router.push(`/practice/${data.sessionId}`);
    } catch {
      setError("网络请求失败，请检查网络连接后重试");
    } finally {
      setCreating(false);
    }
  };

  const effectivePlanCount =
    availableCount !== null && availableCount > 0
      ? Math.min(prefs.count, availableCount)
      : prefs.count;

  return (
    <div className="max-w-3xl mx-auto space-y-6 lexi-enter">
      {/* Clean Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            开始练习
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            选择模式、范围与题量，即刻进入沉浸式背词。
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2 text-xs">
          <span className="text-[var(--text-secondary)]">可练词数</span>
          {availableCount === null ? (
            <Skeleton className="h-4 w-12" />
          ) : (
            <strong className="font-en text-sm text-[var(--brand)]">
              {availableCount} 词
            </strong>
          )}
        </div>
      </header>

      {error && (
        <div className="rounded-xl bg-[var(--wrong-soft)] border border-[var(--wrong)]/25 px-4 py-3 text-xs text-[var(--wrong)] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {prefs.scopes.includes("custom_ids") && prefs.customWordIds?.length && (
        <div className="rounded-2xl border border-[var(--brand)]/35 bg-[var(--brand-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs sm:text-sm text-[var(--text-primary)]">
            已勾选 <strong>{prefs.customWordIds.length}</strong> 个指定单词创建专项练习
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setPrefs((p) => ({
                ...p,
                scopes: ["ultra_high", "high_freq"],
                customWordIds: undefined,
                count: 25,
              }))
            }
          >
            清除勾选
          </Button>
        </div>
      )}

      {/* Focused 3-Step Core Configuration Surface */}
      <div className="rounded-2xl lexi-surface p-5 sm:p-7 space-y-7">
        {/* Step 1: Practice Mode */}
        <section className="space-y-3">
          <p className="text-xs font-medium text-[var(--text-secondary)]">第一步 · 练习模式</p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {(Object.keys(MODE_LABELS) as PracticeMode[]).map((m) => {
              const info = MODE_LABELS[m];
              const active = prefs.mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPrefs((p) => ({ ...p, mode: m }))}
                  className={cn(
                    "text-left rounded-xl px-3.5 py-3 border transition-all duration-150 cursor-pointer",
                    active
                      ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[13px] font-semibold leading-tight">{info.short}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </div>
                  <p className="text-[11px] text-[var(--text-tertiary)] mt-1 line-clamp-1">
                    {m === "zh2en"
                      ? "看中文写英文"
                      : m === "en2zh"
                      ? "看英文写中文"
                      : m === "mixed"
                      ? "中英各半交替"
                      : m === "listen"
                      ? "听发音拼写"
                      : "翻卡主动回忆"}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Core Word Scope */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              第二步 · 词汇范围（支持多选）
            </p>
            {breakdown && (
              <span className="text-[11px] text-[var(--text-tertiary)]">
                高频 {breakdown.highFreq} · 中频 {breakdown.mediumFreq} · 低频 {breakdown.lowFreq}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {PRIMARY_SCOPES.map((opt) => {
              const active = isPrimaryScopeActive(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => toggleScope(opt.id)}
                  className={cn(
                    "text-left rounded-xl px-3.5 py-3 border transition-all duration-150 cursor-pointer",
                    active
                      ? "border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#0B1915]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-[var(--brand)]/50"
                  )}
                >
                  <p className="text-[13px] font-semibold leading-tight">{opt.label}</p>
                  <p
                    className={cn(
                      "text-[11px] mt-1",
                      active ? "opacity-85" : "text-[var(--text-tertiary)]"
                    )}
                  >
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 3: Word Count */}
        <section className="space-y-3">
          <p className="text-xs font-medium text-[var(--text-secondary)]">第三步 · 练习数量</p>
          <div className="flex flex-wrap items-center gap-2">
            {PRIMARY_COUNTS.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => {
                  setPrefs((p) => ({ ...p, count: num }));
                  setCustomCountInput(String(num));
                  setShowCustomCount(false);
                }}
                className={cn(
                  "h-10 min-w-[3.5rem] px-4 rounded-xl text-sm font-medium border cursor-pointer transition-all duration-150 font-en",
                  prefs.count === num && !showCustomCount
                    ? "border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#0B1915]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-[var(--brand)]/50"
                )}
              >
                {num}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowCustomCount((v) => !v)}
              className={cn(
                "h-10 px-4 rounded-xl text-sm font-medium border cursor-pointer transition-all duration-150",
                showCustomCount
                  ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              自定义
            </button>
            {availableCount !== null && availableCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPrefs((p) => ({ ...p, count: availableCount }));
                  setCustomCountInput(String(availableCount));
                  setShowCustomCount(false);
                }}
                className={cn(
                  "h-10 px-3.5 rounded-xl text-xs font-medium border cursor-pointer transition-all duration-150",
                  prefs.count === availableCount && !showCustomCount
                    ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                全部 ({availableCount})
              </button>
            )}
          </div>

          {showCustomCount && (
            <div className="flex items-center gap-2.5 pt-1">
              <Input
                type="number"
                min={1}
                max={3000}
                value={customCountInput}
                onChange={(e) => {
                  setCustomCountInput(e.target.value);
                  const val = Number(e.target.value);
                  if (Number.isInteger(val) && val >= 1 && val <= 3000) {
                    setPrefs((p) => ({ ...p, count: val }));
                  }
                }}
                className="w-28 h-10 font-en"
              />
              <span className="text-xs text-[var(--text-secondary)]">个单词（单轮绝不重复）</span>
            </div>
          )}

          {countExceedsAvailable && (
            <div className="rounded-xl bg-[var(--unfamiliar-soft)] px-3.5 py-2 text-xs text-[var(--unfamiliar)] flex items-center justify-between gap-2">
              <span>
                当前目标（{prefs.count} 词）超过可用词数，开始后将自动按 {availableCount} 词组卷。
              </span>
              <button
                type="button"
                className="underline font-medium shrink-0 cursor-pointer"
                onClick={() => {
                  if (availableCount) {
                    setPrefs((p) => ({ ...p, count: availableCount }));
                    setCustomCountInput(String(availableCount));
                  }
                }}
              >
                对齐
              </button>
            </div>
          )}
        </section>

        {/* Primary CTA right below the 3 core steps */}
        <div className="pt-2">
          <Button
            size="lg"
            loading={creating}
            disabled={availableCount === 0}
            onClick={handleStartPractice}
            className="w-full h-12 text-[15px]"
          >
            <Play className="h-4 w-4 fill-current" />
            开始练习 · {MODE_LABELS[prefs.mode].short}（{effectivePlanCount} 词）
          </Button>
        </div>
      </div>

      {/* Expandable Advanced Filters & Options Drawer (100% of all advanced features preserved) */}
      <div className="rounded-2xl lexi-surface overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[var(--bg-subtle)]/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 text-[var(--brand)]" />
            <span className="text-sm font-medium text-[var(--text-primary)]">
              高级筛选与辅助设置
            </span>
            <span className="text-xs text-[var(--text-tertiary)] hidden sm:inline">
              A/B/C/G 分级 · 真题年份 · 混合比例 · 排序与自动切换
            </span>
          </div>
          <ChevronDown
            className={cn(
              "h-4 w-4 text-[var(--text-tertiary)] transition-transform duration-200",
              showAdvanced && "rotate-180"
            )}
          />
        </button>

        {showAdvanced && (
          <div className="px-5 sm:px-6 pb-6 pt-2 border-t border-[var(--border-subtle)] space-y-5 lexi-enter">
            {(
              [
                { key: "level", title: "按原文档学习分级（A/B/C/G）" },
                { key: "freq", title: "细粒度真题词频区间" },
                { key: "personal", title: "按个人学习状态" },
              ] as const
            ).map((sec) => (
              <div key={sec.key}>
                <p className="text-xs text-[var(--text-secondary)] mb-2">{sec.title}</p>
                <div className="flex flex-wrap gap-2">
                  {ADVANCED_SCOPES.filter((o) => o.group === sec.key).map((opt) => {
                    const selected = prefs.scopes.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleScope(opt.id)}
                        className={cn(
                          "rounded-xl px-3 py-1.5 text-xs border transition-colors cursor-pointer flex items-center gap-1.5",
                          selected
                            ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                            : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:border-[var(--brand)]/50"
                        )}
                      >
                        <span>{opt.label}</span>
                        <span className="opacity-70 text-[11px]">{opt.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {prefs.scopes.includes("custom_freq") && (
              <div className="space-y-2">
                <p className="text-xs text-[var(--text-secondary)]">自定义累计出现次数区间</p>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={0}
                    max={300}
                    value={prefs.customMinFreq ?? 0}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, customMinFreq: Math.max(0, Number(e.target.value)) }))
                    }
                    className="w-24 h-9"
                  />
                  <span className="text-xs text-[var(--text-secondary)]">次 至</span>
                  <Input
                    type="number"
                    min={0}
                    max={300}
                    value={prefs.customMaxFreq ?? 100}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, customMaxFreq: Math.max(0, Number(e.target.value)) }))
                    }
                    className="w-24 h-9"
                  />
                  <span className="text-xs text-[var(--text-secondary)]">次</span>
                </div>
              </div>
            )}

            {/* Year count filter */}
            <div className="space-y-2">
              <p className="text-xs text-[var(--text-secondary)]">跨年份出现次数筛选（2021—2025）</p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { val: 0, label: "不限" },
                  { val: 5, label: "连续 5 年均出现" },
                  { val: 4, label: "至少 4 年" },
                  { val: 3, label: "至少 3 年" },
                  { val: 2, label: "至少 2 年" },
                  { val: 1, label: "至少 1 年" },
                ].map((y) => (
                  <button
                    key={y.val}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, minYearCount: y.val }))}
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors",
                      (prefs.minYearCount ?? 0) === y.val
                        ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                        : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    )}
                  >
                    {y.label}
                  </button>
                ))}
              </div>
            </div>

            {/* High/Low mix ratio */}
            {showMixRatio && (
              <div className="space-y-2">
                <p className="text-xs text-[var(--text-secondary)]">高频（≥5次）与低频/其他词配比</p>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: "70_30", label: "高频 70% · 低频 30%" },
                      { id: "80_20", label: "高频 80% · 低频 20%" },
                      { id: "50_50", label: "高频 50% · 低频 50%" },
                      { id: "random", label: "完全随机" },
                      { id: "custom", label: "自定义比例" },
                    ] as Array<{ id: MixRatioPreset; label: string }>
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setPrefs((p) => ({ ...p, mixRatio: r.id }))}
                      className={cn(
                        "px-3 py-1.5 rounded-lg text-xs border cursor-pointer transition-colors",
                        prefs.mixRatio === r.id
                          ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                          : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      )}
                    >
                      {r.label}
                    </button>
                  ))}
                  {prefs.mixRatio === "custom" && (
                    <div className="flex items-center gap-1.5 text-xs">
                      <span>高频</span>
                      <Input
                        type="number"
                        min={10}
                        max={90}
                        value={prefs.customHighPercent ?? 70}
                        onChange={(e) =>
                          setPrefs((p) => ({
                            ...p,
                            customHighPercent: Math.min(90, Math.max(10, Number(e.target.value))),
                          }))
                        }
                        className="w-20 h-8"
                      />
                      <span>%</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Sorting & Behavior toggles */}
            <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)]">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1.5">出题顺序</label>
                <select
                  value={prefs.sortBy}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, sortBy: e.target.value as PracticeSortBy }))
                  }
                  className="w-full h-10 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-xs text-[var(--text-primary)]"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-2 pt-1">
                {(
                  [
                    { key: "autoPlayAudio", label: "自动播放读音" },
                    { key: "showPhonetic", label: "显示国际音标" },
                    { key: "showHomophonic", label: "显示中文谐音" },
                    { key: "showFrequency", label: "显示真题词频" },
                    { key: "enableTimer", label: "开启答题计时" },
                    { key: "autoNextOnCorrect", label: "答对自动下一题" },
                    { key: "retryWrongAtEnd", label: "结束重练错词" },
                    { key: "prioritizeUnmastered", label: "优先未掌握词" },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(prefs[opt.key])}
                      onChange={(e) => setPrefs((p) => ({ ...p, [opt.key]: e.target.checked }))}
                      className="h-3.5 w-3.5 rounded accent-[var(--brand)] cursor-pointer"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PracticeSetupPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-3xl mx-auto space-y-5">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      }
    >
      <PracticeSetupInner />
    </Suspense>
  );
}
