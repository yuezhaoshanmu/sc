"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  CheckCircle2,
  Flame,
  HelpCircle,
  History,
  Home,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Button, Badge, ListPageSkeleton, PageError } from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import { setPreloadedSession } from "@/lib/client/cache";
import { MODE_LABELS } from "@/lib/constants";
import { formatBeijingDateTime, formatDuration } from "@/lib/time";
import type { PracticeItemRecord, PracticeSessionRecord, UserWordStat, WordRecord } from "@/lib/types";

interface SummaryItem extends PracticeItemRecord {
  word: WordRecord;
  user_stat: UserWordStat | null;
}

export default function PracticeSummaryPage() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const sessionId = params.sessionId;

  const [session, setSession] = useState<PracticeSessionRecord | null>(null);
  const [items, setItems] = useState<SummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/practice/sessions/${sessionId}`);
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(data.error || "加载结算报告失败");
          return;
        }
        setSession(data.session);
        setItems(data.items || []);
      } catch {
        if (active) setError("网络异常，无法加载结算报告");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [sessionId]);

  const wrongItems = useMemo(() => items.filter((it) => it.result === "wrong"), [items]);
  const unfamiliarItems = useMemo(() => items.filter((it) => it.result === "unfamiliar"), [items]);
  const issueItems = useMemo(
    () => items.filter((it) => it.result === "wrong" || it.result === "unfamiliar"),
    [items]
  );
  const masteredInSession = useMemo(
    () => items.filter((it) => it.user_stat?.mastery_level === "mastered").length,
    [items]
  );

  const avgResponseSec = useMemo(() => {
    const answered = items.filter((it) => it.response_time_ms && it.response_time_ms > 0);
    if (answered.length === 0) return 0;
    const sumMs = answered.reduce((acc, it) => acc + (it.response_time_ms || 0), 0);
    return Math.round((sumMs / answered.length / 1000) * 10) / 10;
  }, [items]);

  const startNewRetrySession = async (
    kind: "wrong" | "unfamiliar" | "again",
    wordIds?: number[]
  ) => {
    if (!session) return;
    setRetrying(kind);
    try {
      const nextPrefs =
        kind === "again"
          ? session.settings
          : {
              ...session.settings,
              scopes: ["custom_ids" as const],
              customWordIds: wordIds || [],
              count: (wordIds || []).length,
            };

      const title =
        kind === "wrong"
          ? "错词专项重练"
          : kind === "unfamiliar"
          ? "不熟词专项强化"
          : `${MODE_LABELS[session.mode]?.short} · 再来一组`;

      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          preferences: nextPrefs,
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
      setRetrying(null);
    }
  };

  if (loading) return <ListPageSkeleton rows={5} />;
  if (error || !session) return <PageError message={error || "未找到练习报告"} />;

  const acc = Number(session.accuracy || 0);
  const encouragement =
    acc >= 90
      ? "记忆非常扎实！保持这种节奏，高频词汇已经稳稳握在手里。"
      : acc >= 70
      ? "表现不错，把本轮的错词再巩固一遍，正确率会迅速突破 90%。"
      : "暴露出的生词正是最值钱的提分点，趁热把本轮错词和不熟词过一遍吧。";

  return (
    <div className="max-w-3xl mx-auto space-y-6 lexi-enter">
      {/* Calm Celebration Hero */}
      <section className="rounded-3xl lexi-surface p-6 sm:p-8 text-center space-y-4 lexi-pop">
        <div className="h-12 w-12 rounded-2xl bg-[var(--correct-soft)] text-[var(--correct)] flex items-center justify-center mx-auto">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <div>
          <p className="text-xs text-[var(--text-tertiary)]">
            {formatBeijingDateTime(session.started_at)} · {MODE_LABELS[session.mode]?.name}
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] mt-1">
            本轮练习完成
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1.5 max-w-md mx-auto">
            {encouragement}
          </p>
        </div>

        {/* Core Accuracy + Streak Highlights */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          <div className="rounded-2xl bg-[var(--bg-subtle)]/70 p-3.5">
            <p className="text-[11px] text-[var(--text-tertiary)]">独立答对率</p>
            <p className="font-en text-2xl font-semibold text-[var(--correct)] mt-0.5">
              {acc.toFixed(1)}%
            </p>
          </div>
          <div className="rounded-2xl bg-[var(--bg-subtle)]/70 p-3.5">
            <p className="text-[11px] text-[var(--text-tertiary)]">独立答对 / 总题</p>
            <p className="font-en text-2xl font-semibold text-[var(--text-primary)] mt-0.5">
              {session.correct_count}/{session.completed_count}
            </p>
          </div>
          <div className="rounded-2xl bg-[var(--bg-subtle)]/70 p-3.5">
            <p className="text-[11px] text-[var(--text-tertiary)]">最长连对</p>
            <p className="font-en text-2xl font-semibold text-[var(--brand)] mt-0.5 inline-flex items-center gap-1">
              <Flame className="h-4 w-4" />
              {session.max_streak}
            </p>
          </div>
          <div className="rounded-2xl bg-[var(--bg-subtle)]/70 p-3.5">
            <p className="text-[11px] text-[var(--text-tertiary)]">均题耗时</p>
            <p className="font-en text-2xl font-semibold text-[var(--text-primary)] mt-0.5">
              {avgResponseSec}s
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[var(--text-tertiary)] pt-1">
          <span>错误 {session.wrong_count}</span>
          <span>·</span>
          <span>不熟 {session.unfamiliar_count}</span>
          <span>·</span>
          <span>提示 {session.hinted_count}</span>
          <span>·</span>
          <span>时长 {formatDuration(session.active_duration_seconds)}</span>
          {masteredInSession > 0 && (
            <>
              <span>·</span>
              <span className="text-[var(--correct)] font-medium">
                已掌握 {masteredInSession} 词
              </span>
            </>
          )}
        </div>

        {/* Primary Next-Step Actions */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-3">
          {wrongItems.length > 0 && (
            <Button
              variant="danger"
              size="lg"
              loading={retrying === "wrong"}
              onClick={() =>
                startNewRetrySession(
                  "wrong",
                  wrongItems.map((it) => it.word_id)
                )
              }
            >
              <RotateCcw className="h-4 w-4" />
              重练本轮错词 ({wrongItems.length})
            </Button>
          )}
          {unfamiliarItems.length > 0 && (
            <Button
              variant="warning"
              size="lg"
              loading={retrying === "unfamiliar"}
              onClick={() =>
                startNewRetrySession(
                  "unfamiliar",
                  unfamiliarItems.map((it) => it.word_id)
                )
              }
            >
              <HelpCircle className="h-4 w-4" />
              重练不熟词 ({unfamiliarItems.length})
            </Button>
          )}
          <Button
            size="lg"
            loading={retrying === "again"}
            onClick={() => startNewRetrySession("again")}
          >
            <Sparkles className="h-4 w-4" />
            再来一组
          </Button>
          <Link href="/dashboard">
            <Button variant="outline" size="lg">
              <Home className="h-4 w-4" />
              返回首页
            </Button>
          </Link>
        </div>
      </section>

      {/* Wrong & Unfamiliar Words Breakdown */}
      {issueItems.length > 0 && (
        <section className="rounded-2xl lexi-surface p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              本轮需要重点复习（{issueItems.length} 词）
            </h2>
            <Link
              href={`/history/${sessionId}`}
              className="text-xs text-[var(--brand)] hover:underline inline-flex items-center gap-1"
            >
              <History className="h-3.5 w-3.5" />
              查看全部题目明细
            </Link>
          </div>

          <div className="divide-y divide-[var(--border-subtle)]">
            {issueItems.map((it) => (
              <div
                key={it.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-en text-base font-semibold text-[var(--text-primary)]">
                      {it.word?.word}
                    </span>
                    {it.word && <PronunciationButton word={it.word.word} size="sm" />}
                    <span className="font-ipa text-xs text-[var(--brand)]">
                      /{it.word?.phonetic}/
                    </span>
                    <Badge variant={it.result === "wrong" ? "wrong" : "unfamiliar"}>
                      {it.result === "wrong" ? "答错" : "不熟"}
                    </Badge>
                    <Badge variant="brand">真题 {it.word?.total_frequency ?? 0} 次</Badge>
                  </div>
                  <p className="text-sm text-[var(--text-secondary)]">{it.word?.meanings}</p>
                  {it.user_answer && it.result === "wrong" && (
                    <p className="text-xs text-[var(--text-tertiary)]">
                      你的作答：
                      <span className="line-through text-[var(--wrong)]">{it.user_answer}</span>
                      {" · "}历史累计错误 {it.user_stat?.wrong_count ?? 1} 次
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
