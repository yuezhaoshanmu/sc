"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Clock, Play, Sparkles } from "lucide-react";
import {
  Button,
  Badge,
  ListPageSkeleton,
  PageError,
  EmptyState,
  StaleBanner,
} from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import { setPreloadedSession, useCachedResource } from "@/lib/client/cache";
import { MASTERY_LABELS } from "@/lib/constants";
import { formatBeijingDateTime } from "@/lib/time";
import type { MasteryLevel, WordWithUserStat } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PriorityWord extends WordWithUserStat {
  priority_score?: number;
}

interface ReviewPayload {
  dueCount: number;
  dueItems: PriorityWord[];
  upcomingItems: PriorityWord[];
  smartRecommended: PriorityWord[];
}

export default function ReviewPage() {
  const router = useRouter();
  const { data, loading, refreshing, error, backgroundError, refetch } =
    useCachedResource<ReviewPayload>("review", "/api/user/review", {
      staleTimeMs: 30_000,
    });
  const [starting, setStarting] = useState(false);

  const startSessionWithWords = async (title: string, words: PriorityWord[]) => {
    if (words.length === 0) return;
    setStarting(true);
    try {
      const ids = words.slice(0, 50).map((w) => w.id);
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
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
          setPreloadedSession(json.sessionId, {
            session: json.session,
            items: json.items,
          });
        }
        router.push(`/practice/${json.sessionId}`);
      }
    } finally {
      setStarting(false);
    }
  };

  if (loading && !data) return <ListPageSkeleton rows={6} />;
  if (error && !data) return <PageError message={error} onRetry={refetch} />;

  const dueItems = data?.dueItems || [];
  const upcomingItems = data?.upcomingItems || [];
  const smartRecommended = data?.smartRecommended || [];

  return (
    <div className="space-y-6 lexi-enter">
      {/* Non-destructive stale banner: NEVER wipes out already-displayed review words! */}
      {backgroundError && (
        <StaleBanner message={backgroundError} onRetry={refetch} refreshing={refreshing} />
      )}

      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            今日智能复习
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            间隔周期 10分钟 → 1天 → 3天 → 7天 → 14天 → 30天 · 优先高频、易错与到期词汇
          </p>
        </div>
        <Button
          size="lg"
          loading={starting}
          disabled={dueItems.length === 0 && smartRecommended.length === 0}
          onClick={() =>
            dueItems.length > 0
              ? startSessionWithWords(`今日到期复习 · ${Math.min(50, dueItems.length)}词`, dueItems)
              : startSessionWithWords(`智能推荐背词 · ${smartRecommended.length}词`, smartRecommended)
          }
        >
          <Play className="h-4 w-4 fill-current" />
          {dueItems.length > 0
            ? `开始今日复习 (${Math.min(50, dueItems.length)} 词)`
            : "开始智能推荐练习"}
        </Button>
      </header>

      {/* Due Now */}
      <section className="rounded-2xl lexi-surface p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[var(--brand)]" />
            当前到期复习（{dueItems.length} 词）
          </h2>
          <span className="text-xs text-[var(--text-tertiary)] hidden sm:inline">
            跨 3 日且双向独立答对自动升级为已掌握
          </span>
        </div>

        {dueItems.length === 0 ? (
          <EmptyState
            title="当前没有到期复习单词"
            description="你已完成现阶段所有到期复习，可以直接练习下方智能推荐的高频词汇。"
          />
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {dueItems.slice(0, 40).map((w) => {
              const st = w.user_stat!;
              const mKey = (st.mastery_level || "learning") as MasteryLevel;
              return (
                <div
                  key={w.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-en text-base font-semibold text-[var(--text-primary)]">
                        {w.word}
                      </span>
                      <PronunciationButton word={w.word} size="sm" />
                      <span className="font-ipa text-xs text-[var(--brand)]">/{w.phonetic}/</span>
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
                    <p className="text-sm text-[var(--text-secondary)] mt-0.5">{w.meanings}</p>
                  </div>
                  <div className="text-xs text-[var(--text-tertiary)] sm:text-right shrink-0">
                    <p>
                      阶段 {st.review_stage}/6 · 错 {st.wrong_count} · 不熟 {st.unfamiliar_count}
                    </p>
                    <p className="text-[var(--unfamiliar)] mt-0.5">
                      计划：{formatBeijingDateTime(st.next_review_at)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Upcoming Schedule */}
      {upcomingItems.length > 0 && (
        <section className="rounded-2xl lexi-surface p-5 sm:p-6 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--text-tertiary)]" />
            即将到期的复习计划（前 {upcomingItems.length} 词）
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {upcomingItems.slice(0, 12).map((w) => (
              <div
                key={w.id}
                className="rounded-xl border border-[var(--border-subtle)] p-3 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-en font-semibold text-sm text-[var(--text-primary)] truncate">
                    {w.word}
                  </span>
                  <Badge>阶段 {w.user_stat?.review_stage}/6</Badge>
                </div>
                <p className="text-[var(--text-secondary)] truncate">{w.meanings}</p>
                <p className="text-[11px] text-[var(--brand)]">
                  下次：{formatBeijingDateTime(w.user_stat?.next_review_at)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Smart Recommended */}
      <section className="rounded-2xl lexi-surface p-5 sm:p-6 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--brand)]" />
            智能推荐优先攻克（TOP 12）
          </h2>
          <Button
            variant="outline"
            size="sm"
            loading={starting}
            onClick={() => startSessionWithWords("智能推荐强化 · 25词", smartRecommended)}
          >
            练习这组词
          </Button>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {smartRecommended.slice(0, 12).map((w) => (
            <div
              key={w.id}
              className="rounded-xl bg-[var(--bg-subtle)]/60 px-3.5 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="font-en font-semibold text-sm text-[var(--text-primary)] truncate">
                  {w.word}
                </p>
                <p className="text-xs text-[var(--text-secondary)] truncate">{w.meanings}</p>
              </div>
              <Badge variant="brand">{w.total_frequency}次</Badge>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
