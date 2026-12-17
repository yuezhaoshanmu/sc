"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, RotateCcw } from "lucide-react";
import {
  Button,
  Card,
  Badge,
  ListPageSkeleton,
  PageError,
  StaleBanner,
} from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import { setPreloadedSession, useCachedResource } from "@/lib/client/cache";
import { MODE_LABELS } from "@/lib/constants";
import { formatBeijingDateTime, formatDuration } from "@/lib/time";
import type { PracticeItemRecord, PracticeSessionRecord, WordRecord } from "@/lib/types";

interface DetailItem extends PracticeItemRecord {
  word: WordRecord;
}

export default function HistoryDetailPage() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const [onlyWrong, setOnlyWrong] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const { data, loading, error, backgroundError, refetch } = useCachedResource<{
    session: PracticeSessionRecord;
    items: DetailItem[];
  }>(`history:${params.sessionId}`, `/api/practice/sessions/${params.sessionId}`, {
    staleTimeMs: 60_000,
  });

  const session = data?.session || null;
  const items = useMemo(() => data?.items || [], [data]);

  const wrongAndUnfamiliar = useMemo(
    () => items.filter((it) => it.result === "wrong" || it.result === "unfamiliar"),
    [items]
  );

  const visibleItems = onlyWrong ? wrongAndUnfamiliar : items;

  const retryWrongWords = async () => {
    if (!session || wrongAndUnfamiliar.length === 0) return;
    setRetrying(true);
    try {
      const ids = wrongAndUnfamiliar.map((it) => it.word_id);
      const res = await fetch("/api/practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `历史错词重练 · ${ids.length}词`,
          preferences: {
            ...session.settings,
            scopes: ["custom_ids"],
            customWordIds: ids,
            count: ids.length,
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
      setRetrying(false);
    }
  };

  if (loading && !session) return <ListPageSkeleton rows={7} />;
  if ((error || !session) && !data) {
    return <PageError message={error || "未找到该练习记录"} onRetry={refetch} />;
  }
  if (!session) return null;

  return (
    <div className="space-y-5 lexi-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/history"
            className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--brand)] mb-1.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回历史记录
          </Link>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            {session.title}
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)] mt-1">
            {formatBeijingDateTime(session.started_at)} · {MODE_LABELS[session.mode]?.name} · 独立率{" "}
            {Number(session.accuracy || 0).toFixed(1)}% · 时长{" "}
            {formatDuration(session.active_duration_seconds)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={onlyWrong ? "primary" : "outline"}
            size="sm"
            onClick={() => setOnlyWrong((v) => !v)}
          >
            {onlyWrong ? "显示全部题目" : `只看错词与不熟 (${wrongAndUnfamiliar.length})`}
          </Button>
          {wrongAndUnfamiliar.length > 0 && (
            <Button variant="danger" size="sm" loading={retrying} onClick={retryWrongWords}>
              <RotateCcw className="h-3.5 w-3.5" />
              重练本轮错词
            </Button>
          )}
        </div>
      </div>

      {backgroundError && <StaleBanner message={backgroundError} onRetry={refetch} />}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-[var(--bg-subtle)]/60 border-b border-[var(--border-subtle)] text-left text-[11px] font-medium text-[var(--text-muted)]">
                <th className="py-3 pl-4 pr-2">#</th>
                <th className="py-3 px-2">单词 / 题目</th>
                <th className="py-3 px-2">我的作答</th>
                <th className="py-3 px-2">正确答案</th>
                <th className="py-3 px-2">首次结果</th>
                <th className="py-3 px-2">提示/不熟</th>
                <th className="py-3 pr-4 pl-2 text-right">耗时</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {visibleItems.map((it) => (
                <tr key={it.id} className="hover:bg-[var(--bg-subtle)]/35 transition-colors">
                  <td className="py-3 pl-4 pr-2 font-mono text-[11px] text-[var(--text-muted)]">
                    {it.question_order}
                  </td>
                  <td className="py-3 px-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-en font-semibold text-[var(--text-primary)]">
                        {it.word?.word}
                      </span>
                      {it.word && <PronunciationButton word={it.word.word} size="sm" />}
                    </div>
                    <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
                      {it.prompt_snapshot}
                    </p>
                  </td>
                  <td className="py-3 px-2 text-[12px]">
                    {it.user_answer ? (
                      <span
                        className={
                          it.result === "wrong"
                            ? "text-[var(--wrong)] font-medium"
                            : "text-[var(--text-primary)]"
                        }
                      >
                        {it.user_answer}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">—</span>
                    )}
                    {it.manual_review_approved && (
                      <div className="mt-1">
                        <Badge variant="brand">人工复核通过</Badge>
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-2 text-[12px]">
                    <p className="font-medium text-[var(--text-primary)]">
                      {it.correct_answer_snapshot}
                    </p>
                    <p className="text-[var(--text-secondary)]">{it.word?.meanings}</p>
                  </td>
                  <td className="py-3 px-2 whitespace-nowrap">
                    <Badge
                      variant={
                        it.result === "correct"
                          ? "correct"
                          : it.result === "hinted_correct"
                          ? "brand"
                          : it.result === "unfamiliar"
                          ? "unfamiliar"
                          : it.result === "wrong"
                          ? "wrong"
                          : "default"
                      }
                    >
                      {it.result === "correct"
                        ? "独立答对"
                        : it.result === "hinted_correct"
                        ? "提示答对"
                        : it.result === "unfamiliar"
                        ? "不熟"
                        : it.result === "wrong"
                        ? "答错"
                        : "未作答"}
                    </Badge>
                  </td>
                  <td className="py-3 px-2 text-[12px] text-[var(--text-secondary)]">
                    {it.used_hint ? "用了提示" : "独立"} / {it.is_unfamiliar ? "点过不熟" : "否"}
                  </td>
                  <td className="py-3 pr-4 pl-2 text-right text-[12px] text-[var(--text-muted)] whitespace-nowrap">
                    {it.response_time_ms ? `${(it.response_time_ms / 1000).toFixed(1)}s` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
