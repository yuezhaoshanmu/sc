"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Play, Star } from "lucide-react";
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
import { MASTERY_LABELS } from "@/lib/constants";
import type { MasteryLevel, WordWithUserStat } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function FavoritesPage() {
  const router = useRouter();
  const [starting, setStarting] = useState(false);

  const { data, loading, refreshing, error, backgroundError, refetch, mutate } =
    useCachedResource<{ items: WordWithUserStat[]; total: number }>(
      "favorites",
      "/api/user/favorites",
      { staleTimeMs: 30_000 }
    );

  const items = data?.items || [];

  const removeFavorite = async (wordId: number) => {
    mutate((prev) =>
      prev ? { items: prev.items.filter((w) => w.id !== wordId), total: prev.items.length - 1 } : prev
    );
    await fetch("/api/user/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wordId, favorite: false }),
    });
    invalidateCacheKeys(["favorites", "word-state-lite"]);
  };

  const practiceFavorites = async () => {
    if (items.length === 0) return;
    setStarting(true);
    try {
      const ids = items.map((w) => w.id);
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `收藏词汇专练 · ${ids.length}词`,
          preferences: {
            mode: "mixed",
            scopes: ["custom_ids"],
            customWordIds: ids,
            count: ids.length,
            sortBy: "freq_desc",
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
            我的收藏
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            整理你重点标记的高价值考词，随时发起专项巩固。
          </p>
        </div>
        <Button loading={starting} disabled={items.length === 0} onClick={practiceFavorites}>
          <Play className="h-4 w-4 fill-current" />
          练习收藏词汇 ({items.length})
        </Button>
      </header>

      {loading && !data ? (
        <ListPageSkeleton rows={5} />
      ) : error && !data ? (
        <PageError message={error} onRetry={refetch} />
      ) : items.length === 0 ? (
        <div className="rounded-2xl lexi-surface">
          <EmptyState
            title="暂无收藏单词"
            description="在词库或练习卡片中点击星标即可收藏重点词汇。"
          />
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {items.map((w) => {
            const mKey: MasteryLevel = w.user_stat?.mastery_level ?? "unlearned";
            return (
              <div
                key={w.id}
                className="rounded-2xl lexi-surface p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-en text-lg font-semibold text-[var(--text-primary)]">
                        {w.word}
                      </span>
                      <p className="font-ipa text-xs text-[var(--brand)]">/{w.phonetic}/</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFavorite(w.id)}
                      title="取消收藏"
                      className="text-[var(--favorite)] hover:opacity-75 cursor-pointer p-1"
                    >
                      <Star className="h-4 w-4 fill-current" />
                    </button>
                  </div>
                  <p className="text-sm text-[var(--text-primary)]">{w.meanings}</p>
                  <p className="text-xs text-[var(--text-tertiary)]">
                    谐音：{w.chinese_pronunciation}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="brand">{w.total_frequency}次</Badge>
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-lg text-[11px] font-medium",
                        MASTERY_LABELS[mKey].color
                      )}
                    >
                      {MASTERY_LABELS[mKey].label}
                    </span>
                  </div>
                  <PronunciationButton word={w.word} size="sm" />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
