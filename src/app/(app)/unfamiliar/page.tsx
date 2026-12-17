"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Play, RotateCcw } from "lucide-react";
import {
  Button,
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
import { formatBeijingDateTime } from "@/lib/time";
import type { WordWithUserStat } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function UnfamiliarWordsPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"active" | "history">("active");
  const [sort, setSort] = useState<"unfamiliar_desc" | "freq_desc" | "recent">("unfamiliar_desc");
  const [starting, setStarting] = useState(false);

  const { data, loading, refreshing, error, backgroundError, refetch, mutate } =
    useCachedResource<{ items: WordWithUserStat[]; total: number }>(
      `unfamiliar:${tab}:${sort}`,
      `/api/user/unfamiliar?tab=${tab}&sort=${sort}`,
      { staleTimeMs: 30_000 }
    );

  const items = data?.items || [];

  const handleToggle = async (wordId: number, nextUnfamiliar: boolean) => {
    mutate((prev) =>
      prev
        ? {
            ...prev,
            items:
              tab === "active" && !nextUnfamiliar
                ? prev.items.filter((w) => w.id !== wordId)
                : prev.items.map((w) =>
                    w.id === wordId && w.user_stat
                      ? { ...w, user_stat: { ...w.user_stat, is_unfamiliar: nextUnfamiliar } }
                      : w
                  ),
          }
        : prev
    );
    await fetch("/api/user/unfamiliar", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wordId, isUnfamiliar: nextUnfamiliar }),
    });
    invalidateCacheKeys(["unfamiliar", "dashboard", "word-state-lite"]);
  };

  const practiceAll = async () => {
    if (items.length === 0) return;
    setStarting(true);
    try {
      const ids = items.map((w) => w.id);
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `不熟词汇强化 · ${ids.length}词`,
          preferences: {
            mode: "mixed",
            scopes: ["custom_ids"],
            customWordIds: ids,
            count: ids.length,
            sortBy: "smart",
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
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            不熟词汇
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            独立沉淀主动点击「不熟」的单词，支持一键专练与标记已熟悉。
          </p>
        </div>
        <Button loading={starting} disabled={items.length === 0} onClick={practiceAll}>
          <Play className="h-4 w-4 fill-current" />
          练习全部不熟词 ({items.length})
        </Button>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-1">
          {[
            { id: "active", label: "当前不熟清单" },
            { id: "history", label: "历史全部不熟" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as "active" | "history")}
              className={cn(
                "px-3.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors",
                tab === t.id
                  ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)]"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          className="h-9 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-xs text-[var(--text-primary)]"
        >
          <option value="unfamiliar_desc">按不熟次数排序</option>
          <option value="freq_desc">按真题词频排序</option>
          <option value="recent">按最近标记时间</option>
        </select>
      </div>

      {loading && !data ? (
        <ListPageSkeleton rows={5} />
      ) : error && !data ? (
        <PageError message={error} onRetry={refetch} />
      ) : items.length === 0 ? (
        <div className="rounded-2xl lexi-surface">
          <EmptyState
            title="暂无不熟词汇"
            description="在背词练习中遇到不确定的单词时点击「不熟」，系统会自动将其收入此处。"
          />
        </div>
      ) : (
        <div className="rounded-2xl lexi-surface divide-y divide-[var(--border-subtle)]">
          {items.map((w) => {
            const st = w.user_stat!;
            return (
              <div
                key={w.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-en text-lg font-semibold text-[var(--text-primary)]">
                      {w.word}
                    </span>
                    <PronunciationButton word={w.word} size="sm" />
                    <span className="font-ipa text-xs text-[var(--brand)]">/{w.phonetic}/</span>
                    <Badge variant="unfamiliar">不熟 {st.unfamiliar_count} 次</Badge>
                    <Badge variant="brand">真题 {w.total_frequency} 次</Badge>
                  </div>
                  <p className="text-sm text-[var(--text-secondary)]">{w.meanings}</p>
                  <p className="text-xs text-[var(--text-tertiary)]">
                    最近标记：{formatBeijingDateTime(st.last_unfamiliar_at)}
                  </p>
                </div>

                {st.is_unfamiliar ? (
                  <Button variant="outline" size="sm" onClick={() => handleToggle(w.id, false)}>
                    <Check className="h-3.5 w-3.5" />
                    标记已熟悉
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => handleToggle(w.id, true)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    恢复为不熟
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
