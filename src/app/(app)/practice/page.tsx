"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  AudioLines,
  BookOpen,
  Check,
  ChevronDown,
  History,
  Layers,
  PenLine,
  SlidersHorizontal,
} from "lucide-react";
import { Button, Input, Skeleton } from "@/components/ui/primitives";
import { setPreloadedSession, useCachedResource } from "@/lib/client/cache";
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

const MODE_TABS: Array<{
  id: PracticeMode;
  short: string;
  full: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "zh2en", short: "中译英", full: "中译英拼写", desc: "看中文，写出对应的英文单词。", icon: PenLine },
  { id: "en2zh", short: "英译中", full: "英译中释义", desc: "看英文，填写任意一个准确的中文意思。", icon: BookOpen },
  { id: "mixed", short: "双向混合", full: "中英双向混合", desc: "中译英与英译中交替出现，双向巩固。", icon: ArrowLeftRight },
  { id: "listen", short: "听音拼写", full: "听音拼写", desc: "只听读音，根据发音拼写出英文单词。", icon: AudioLines },
  { id: "flashcard", short: "记忆卡片", full: "快速记忆卡片", desc: "先回忆再翻面核对，快速过一遍生词。", icon: Layers },
];

const PRIMARY_SCOPES: Array<{ id: PracticeScope; label: string; hint: string }> = [
  { id: "high_freq", label: "高频词", hint: "真题累计出现 5—9 次（如需含 ≥10 次超高频词，请在高级设置中同时勾选「超高频词」）" },
  { id: "low_freq", label: "低频词", hint: "真题累计出现 1 次的词汇" },
  { id: "high_low_mix", label: "高低频混合", hint: "累计 ≥5 次高频词与 1 次低频词按比例搭配" },
  { id: "all", label: "全部词汇", hint: "完整 3,000 词考纲词库" },
  { id: "wrong_words", label: "错词", hint: "你历史答错过的单词" },
  { id: "unfamiliar", label: "不熟词", hint: "你主动标记为不熟的单词" },
];

const ADVANCED_SCOPES: Array<{
  id: PracticeScope;
  label: string;
  desc: string;
  group: "freq" | "level" | "personal";
}> = [
  { id: "ultra_high", label: "超高频词", desc: "≥ 10 次", group: "freq" },
  { id: "medium_freq", label: "中频词", desc: "2—4 次", group: "freq" },
  { id: "supplement", label: "补充词", desc: "0 次", group: "freq" },
  { id: "full_band_mix", label: "全频段混合", desc: "高/中/低/补充", group: "freq" },
  { id: "custom_freq", label: "自定义词频区间", desc: "自设次数", group: "freq" },
  { id: "level_A", label: "A类 · 核心必背", desc: "300 词", group: "level" },
  { id: "level_B", label: "B类 · 真题巩固", desc: "975 词", group: "level" },
  { id: "level_C", label: "C类 · 扩展阅读", desc: "1500 词", group: "level" },
  { id: "level_G", label: "G类 · 基础自查", desc: "225 词", group: "level" },
  { id: "due_review", label: "今日待复习", desc: "间隔到期", group: "personal" },
  { id: "favorites", label: "我的收藏", desc: "星标词汇", group: "personal" },
  { id: "unlearned", label: "尚未学习", desc: "全新未背", group: "personal" },
  { id: "learned_unmastered", label: "已学未掌握", desc: "巩固冲刺", group: "personal" },
];

const PRIMARY_COUNTS = [10, 20, 25, 30, 50, 100];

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
  const [prefs, setPrefs] = useState<PracticePreferences>({
    ...DEFAULT_PRACTICE_PREFERENCES,
    count: 25,
  });
  const [hydratedPrefs, setHydratedPrefs] = useState(false);
  const [usedSavedPrefs, setUsedSavedPrefs] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [countMode, setCountMode] = useState<"preset" | "custom" | "all">("preset");
  const [customCountInput, setCustomCountInput] = useState("25");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load versioned static 3,000-word index from IndexedDB/memory (<8ms)
  useEffect(() => {
    let active = true;
    getStaticCorpusIndex()
      .then((payload) => {
        if (active) setCorpusWords(payload.words);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Hydrate saved user preferences + URL query overrides once
  useEffect(() => {
    if (hydratedPrefs) return;
    if (!userState && !searchParams.get("scope") && !searchParams.get("ids")) return;

    const saved = userState?.settings?.practice_preferences;
    let next: PracticePreferences = {
      ...DEFAULT_PRACTICE_PREFERENCES,
      count: 25,
      ...(saved || {}),
    };
    if (saved) setUsedSavedPrefs(true);

    const scopeParam = searchParams.get("scope") as PracticeScope | null;
    const sortParam = searchParams.get("sort") as PracticeSortBy | null;
    const idsParam = searchParams.get("ids");

    if (idsParam) {
      const ids = idsParam
        .split(",")
        .map((x) => Number(x))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (ids.length > 0) {
        next = { ...next, scopes: ["custom_ids"], customWordIds: ids, count: ids.length };
      }
    } else if (scopeParam) {
      next = { ...next, scopes: [scopeParam] };
      if (ADVANCED_SCOPES.some((s) => s.id === scopeParam)) {
        setShowAdvanced(true);
      }
    }
    if (sortParam) {
      next = { ...next, sortBy: sortParam };
    }

    setPrefs(next);
    if (typeof next.count === "number") {
      setCustomCountInput(String(next.count));
      if (!PRIMARY_COUNTS.includes(next.count)) {
        setCountMode("custom");
      }
    }
    setHydratedPrefs(true);
  }, [userState, searchParams, hydratedPrefs]);

  // Instant (<5ms) local word count calculation
  const countResult = useMemo(() => {
    if (!corpusWords) return null;
    return computeLocalPracticeCount(corpusWords, userState, prefs);
  }, [corpusWords, userState, prefs]);

  const availableCount = countResult?.availableCount ?? 0;
  const requestedCount = countMode === "all" ? availableCount : Number(prefs.count || 25);
  const effectiveCount =
    corpusWords === null ? requestedCount : Math.min(requestedCount, availableCount);

  const toggleScope = (scope: PracticeScope) => {
    setPrefs((prev) => {
      if (scope === "all") return { ...prev, scopes: ["all"] };
      const cleaned: PracticeScope[] = prev.scopes.filter((s) => s !== "all" && s !== "custom_ids");
      const exists = cleaned.includes(scope);
      const next: PracticeScope[] = exists ? cleaned.filter((s) => s !== scope) : [...cleaned, scope];
      return { ...prev, scopes: next.length > 0 ? next : ["high_freq"] };
    });
  };

  const activeModeMeta = MODE_TABS.find((m) => m.id === prefs.mode) || MODE_TABS[0];

  const scopeSummaryLabel = useMemo(() => {
    if (prefs.scopes.includes("custom_ids")) {
      return `已勾选 ${prefs.customWordIds?.length || 0} 词`;
    }
    const allMeta = [...PRIMARY_SCOPES, ...ADVANCED_SCOPES];
    return prefs.scopes
      .map((s) => allMeta.find((m) => m.id === s)?.label || s)
      .join("、");
  }, [prefs.scopes, prefs.customWordIds]);

  const activeScopeHint = useMemo(() => {
    if (prefs.scopes.length === 1) {
      const p = PRIMARY_SCOPES.find((s) => s.id === prefs.scopes[0]);
      if (p) return p.hint;
    }
    return "支持多选叠加，系统会自动去重且单轮绝不重复出题。";
  }, [prefs.scopes]);

  const handleStart = async () => {
    if (availableCount === 0 && corpusWords !== null) {
      setError("当前筛选条件下暂无可练单词，请调整词汇范围。");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const actualCount =
        countMode === "all"
          ? Math.max(1, availableCount)
          : Math.max(1, Math.min(Number(prefs.count || 25), Math.max(1, availableCount)));
      const finalPrefs: PracticePreferences = { ...prefs, count: actualCount };

      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `${MODE_LABELS[prefs.mode].name} · ${scopeSummaryLabel}`,
          preferences: finalPrefs,
          savePreferences: !prefs.scopes.includes("custom_ids"),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "创建练习失败");
        return;
      }
      if (data.session && data.items) {
        setPreloadedSession(data.sessionId, {
          session: data.session,
          items: data.items,
          synonyms: data.synonyms || {},
        });
      }
      router.push(`/practice/${data.sessionId}`);
    } catch {
      setError("网络连接异常，请重试");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-8 lexi-enter">
      {/* Page Title Row (Screen 02) */}
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-serif-zh text-[34px] sm:text-[40px] font-bold tracking-tight text-[var(--text-primary)]">
          开始练习
        </h1>
        {usedSavedPrefs && (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
            <History className="h-3.5 w-3.5" />
            已沿用上次的设置
          </span>
        )}
      </div>

      {/* Main 2-Column Layout (Left: 3 Questions | Right: Bookmark Summary Card) */}
      <div className="grid lg:grid-cols-12 gap-10 items-start">
        {/* Left Column */}
        <div className="lg:col-span-8 space-y-9">
          {/* 01 怎么练 (Underline Tabs) */}
          <section className="space-y-4">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[13px] font-semibold text-[var(--terracotta)] tabular-nums">01</span>
              <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">怎么练</h2>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-[var(--border-subtle)]">
              {MODE_TABS.map((m) => {
                const Icon = m.icon;
                const active = prefs.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, mode: m.id }))}
                    className={cn(
                      "relative inline-flex items-center gap-2 pb-3 text-[15px] transition-colors cursor-pointer min-h-[44px]",
                      active
                        ? "font-semibold text-[var(--brand)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{m.short}</span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--brand)] rounded-full"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 02 选哪些词 */}
          <section className="space-y-3.5">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[13px] font-semibold text-[var(--terracotta)] tabular-nums">02</span>
              <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">选哪些词</h2>
              <span className="text-[13px] text-[var(--text-tertiary)]">可多选</span>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {PRIMARY_SCOPES.map((s) => {
                const active = prefs.scopes.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleScope(s.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-4 h-11 rounded-[10px] border text-[14.5px] transition-colors cursor-pointer",
                      active
                        ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                        : "border-[var(--border-subtle)] bg-transparent text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    )}
                  >
                    {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                    <span>{s.label}</span>
                  </button>
                );
              })}
            </div>

            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              {activeScopeHint}
            </p>
          </section>

          {/* 03 练多少词 */}
          <section className="space-y-3.5">
            <div className="flex items-baseline gap-2.5">
              <span className="text-[13px] font-semibold text-[var(--terracotta)] tabular-nums">03</span>
              <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">练多少词</h2>
            </div>

            <div className="flex flex-wrap gap-2.5">
              {PRIMARY_COUNTS.map((n) => {
                const active = countMode === "preset" && prefs.count === n;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setCountMode("preset");
                      setPrefs((p) => ({ ...p, count: n }));
                    }}
                    className={cn(
                      "min-w-[60px] px-4 h-11 rounded-[10px] border text-[14.5px] font-medium tabular-nums transition-colors cursor-pointer",
                      active
                        ? "border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#0B1915]"
                        : "border-[var(--border-subtle)] bg-transparent text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    )}
                  >
                    {n}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setCountMode("custom");
                  const val = Math.max(1, Math.min(3000, Number(customCountInput) || 25));
                  setPrefs((p) => ({ ...p, count: val }));
                }}
                className={cn(
                  "px-4 h-11 rounded-[10px] border text-[14.5px] transition-colors cursor-pointer",
                  countMode === "custom"
                    ? "border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#0B1915] font-medium"
                    : "border-[var(--border-subtle)] bg-transparent text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                )}
              >
                自定义
              </button>

              <button
                type="button"
                onClick={() => {
                  setCountMode("all");
                  setPrefs((p) => ({ ...p, count: Math.max(1, availableCount || 3000) }));
                }}
                className={cn(
                  "px-4 h-11 rounded-[10px] border text-[14.5px] transition-colors cursor-pointer",
                  countMode === "all"
                    ? "border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#0B1915] font-medium"
                    : "border-[var(--border-subtle)] bg-transparent text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                )}
              >
                全部
              </button>
            </div>

            {countMode === "custom" && (
              <div className="flex items-center gap-2.5 pt-1">
                <Input
                  type="number"
                  min={1}
                  max={3000}
                  value={customCountInput}
                  onChange={(e) => {
                    setCustomCountInput(e.target.value);
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 1) {
                      setPrefs((p) => ({ ...p, count: Math.min(3000, Math.floor(v)) }));
                    }
                  }}
                  className="w-28"
                />
                <span className="text-[13px] text-[var(--text-secondary)]">个单词（单轮不重复）</span>
              </div>
            )}
          </section>

          {/* Collapsible Advanced Settings (Hairline row, Screen 02) */}
          <section className="border-t border-[var(--border-subtle)] pt-4">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full py-2 flex items-center justify-between text-left cursor-pointer group"
            >
              <div className="flex items-center gap-2.5 text-[14.5px]">
                <SlidersHorizontal className="h-4 w-4 text-[var(--text-secondary)]" />
                <span className="font-medium text-[var(--text-primary)]">高级设置</span>
                <span className="text-[13px] text-[var(--text-tertiary)]">
                  分级、年份、混合比例与顺序
                </span>
              </div>
              <ChevronDown
                className={cn(
                  "h-4 w-4 text-[var(--text-secondary)] transition-transform duration-150",
                  showAdvanced && "rotate-180"
                )}
              />
            </button>

            {showAdvanced && (
              <div className="pt-5 space-y-6 lexi-enter">
                {/* A/B/C/G Levels */}
                <div className="space-y-2">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    原文档词汇分级（A / B / C / G）
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ADVANCED_SCOPES.filter((s) => s.group === "level").map((s) => {
                      const active = prefs.scopes.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleScope(s.id)}
                          className={cn(
                            "px-3 py-1.5 rounded-lg border text-[13px] cursor-pointer transition-colors",
                            active
                              ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                              : "border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                          )}
                        >
                          {s.label} <span className="text-[var(--text-tertiary)]">{s.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fine-grained Frequency Tiers */}
                <div className="space-y-2">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    细粒度词频区间
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ADVANCED_SCOPES.filter((s) => s.group === "freq").map((s) => {
                      const active = prefs.scopes.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleScope(s.id)}
                          className={cn(
                            "px-3 py-1.5 rounded-lg border text-[13px] cursor-pointer transition-colors",
                            active
                              ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                              : "border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                          )}
                        >
                          {s.label} <span className="text-[var(--text-tertiary)]">{s.desc}</span>
                        </button>
                      );
                    })}
                  </div>

                  {prefs.scopes.includes("custom_freq") && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 text-[13px]">
                      <span className="text-[var(--text-secondary)]">累计频次</span>
                      <Input
                        type="number"
                        min={0}
                        value={prefs.customMinFreq ?? 0}
                        onChange={(e) =>
                          setPrefs((p) => ({ ...p, customMinFreq: Number(e.target.value) }))
                        }
                        className="w-20 h-9"
                      />
                      <span>至</span>
                      <Input
                        type="number"
                        min={0}
                        value={prefs.customMaxFreq ?? 50}
                        onChange={(e) =>
                          setPrefs((p) => ({ ...p, customMaxFreq: Number(e.target.value) }))
                        }
                        className="w-20 h-9"
                      />
                      <span className="text-[var(--text-secondary)]">次</span>
                    </div>
                  )}

                  {prefs.scopes.includes("high_low_mix") && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 text-[13px]">
                      <span className="text-[var(--text-secondary)]">高低频配比：</span>
                      {(
                        [
                          { id: "70_30", label: "高70% / 低30%" },
                          { id: "80_20", label: "高80% / 低20%" },
                          { id: "50_50", label: "高50% / 低50%" },
                          { id: "random", label: "完全随机" },
                        ] as Array<{ id: MixRatioPreset; label: string }>
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setPrefs((p) => ({ ...p, mixRatio: r.id }))}
                          className={cn(
                            "px-2.5 py-1 rounded-lg border text-[12.5px] cursor-pointer",
                            prefs.mixRatio === r.id
                              ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                              : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                          )}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Personal Scopes */}
                <div className="space-y-2">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    按个人学习状态
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {ADVANCED_SCOPES.filter((s) => s.group === "personal").map((s) => {
                      const active = prefs.scopes.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleScope(s.id)}
                          className={cn(
                            "px-3 py-1.5 rounded-lg border text-[13px] cursor-pointer transition-colors",
                            active
                              ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                              : "border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                          )}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Year Count */}
                <div className="space-y-2">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    跨年份出现次数（2021—2025）
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { v: 0, label: "不限" },
                      { v: 5, label: "连续 5 年均出现" },
                      { v: 4, label: "至少 4 年" },
                      { v: 3, label: "至少 3 年" },
                      { v: 2, label: "至少 2 年" },
                      { v: 1, label: "至少 1 年" },
                    ].map((opt) => (
                      <button
                        key={opt.v}
                        type="button"
                        onClick={() => setPrefs((p) => ({ ...p, minYearCount: opt.v }))}
                        className={cn(
                          "px-3 py-1.5 rounded-lg text-[13px] cursor-pointer border",
                          (prefs.minYearCount || 0) === opt.v
                            ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                            : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sort & Aux Toggles */}
                <div className="grid sm:grid-cols-2 gap-5 pt-2 border-t border-[var(--border-subtle)]">
                  <div>
                    <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                      出题顺序
                    </label>
                    <select
                      value={prefs.sortBy}
                      onChange={(e) =>
                        setPrefs((p) => ({ ...p, sortBy: e.target.value as PracticeSortBy }))
                      }
                      className="w-full h-11 rounded-[10px] bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-[13.5px] text-[var(--text-primary)]"
                    >
                      {SORT_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-y-2.5 gap-x-3 text-[13px] text-[var(--text-primary)] pt-1">
                    {(
                      [
                        { key: "autoPlayAudio", label: "自动播放读音" },
                        { key: "showPhonetic", label: "显示音标" },
                        { key: "showHomophonic", label: "允许查看谐音" },
                        { key: "showFrequency", label: "显示真题词频" },
                        { key: "enableTimer", label: "开启答题计时" },
                        { key: "autoNextOnCorrect", label: "答对自动下一题" },
                        { key: "retryWrongAtEnd", label: "结束重练错词" },
                        { key: "prioritizeUnmastered", label: "优先未掌握词" },
                      ] as const
                    ).map((t) => (
                      <label key={t.key} className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(prefs[t.key])}
                          onChange={(e) =>
                            setPrefs((p) => ({ ...p, [t.key]: e.target.checked }))
                          }
                          className="h-4 w-4 rounded accent-[var(--brand)]"
                        />
                        <span>{t.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Bookmark Summary Card (Screen 02) */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24">
          <div className="relative rounded-2xl bg-[var(--bg-summary)] px-6 py-7 space-y-5">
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

            <div className="space-y-1.5 pr-6">
              <p className="text-[12.5px] text-[var(--text-secondary)]">这次练习</p>
              <h3 className="font-serif-zh text-[24px] font-bold text-[var(--text-primary)]">
                {activeModeMeta.full}
              </h3>
              <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
                {activeModeMeta.desc}
              </p>
            </div>

            <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3 text-[14px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)] shrink-0">词汇范围</span>
                <span className="text-[var(--text-primary)] font-medium text-right truncate">
                  {scopeSummaryLabel}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">可选词数</span>
                {corpusWords === null ? (
                  <Skeleton className="h-4 w-14" />
                ) : (
                  <span className="text-[var(--text-primary)] font-medium tabular-nums">
                    {availableCount} 词
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-secondary)]">本次练习</span>
                <span className="text-[var(--brand)] font-bold text-[15px] tabular-nums">
                  {effectiveCount} 词
                </span>
              </div>
            </div>

            {corpusWords !== null && availableCount > 0 && requestedCount > availableCount && (
              <p className="text-[12.5px] text-[var(--terracotta)]">
                当前可练 {availableCount} 词，将按实际可练词数出题。
              </p>
            )}

            {error && (
              <div className="rounded-xl bg-[var(--wrong-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--wrong)] flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button
              size="lg"
              loading={creating}
              disabled={corpusWords !== null && availableCount === 0}
              onClick={handleStart}
              className="w-full h-12 text-[15px]"
            >
              {corpusWords !== null && availableCount === 0
                ? "当前无可练单词"
                : `开始练习（${effectiveCount} 词）`}
              {!(corpusWords !== null && availableCount === 0) && (
                <ArrowRight className="h-4 w-4" />
              )}
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function PracticeSetupPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-40" />
          <Skeleton className="h-72 w-full" />
        </div>
      }
    >
      <PracticeSetupInner />
    </Suspense>
  );
}
