"use client";

import React from "react";
import Link from "next/link";
import { ChevronRight, Download, PlayCircle } from "lucide-react";
import {
  Button,
  Card,
  Badge,
  ListPageSkeleton,
  PageError,
  EmptyState,
  StaleBanner,
} from "@/components/ui/primitives";
import { useCachedResource } from "@/lib/client/cache";
import { MODE_LABELS } from "@/lib/constants";
import { formatBeijingDateTime, formatDuration } from "@/lib/time";
import type { PracticeSessionRecord } from "@/lib/types";

export default function HistoryListPage() {
  const { data, loading, error, backgroundError, refetch } = useCachedResource<{
    sessions: PracticeSessionRecord[];
  }>("history", "/api/practice/sessions?limit=100", { staleTimeMs: 25_000 });

  if (loading && !data) return <ListPageSkeleton rows={6} />;
  if (error && !data) return <PageError message={error} onRetry={refetch} />;

  const sessions = data?.sessions || [];

  return (
    <div className="space-y-5 lexi-enter">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            历史练习记录
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            完整保存每一次独立练习会话（北京时间倒序），点击任意一轮可回看明细并重练错词。
          </p>
        </div>
        <a href="/api/user/export?type=records">
          <Button variant="outline" size="sm">
            <Download className="h-3.5 w-3.5" />
            导出记录 CSV
          </Button>
        </a>
      </div>

      {backgroundError && <StaleBanner message={backgroundError} onRetry={refetch} />}

      {sessions.length === 0 ? (
        <Card>
          <EmptyState
            title="还没有练习记录"
            description="完成第一轮背词练习后，这里将按时间完整记录您的每一次努力。"
            action={
              <Link href="/practice">
                <Button>去开始第一轮练习</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <Card className="divide-y divide-[var(--border-subtle)] overflow-hidden">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="p-4 sm:px-5 hover:bg-[var(--bg-subtle)]/35 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] text-[var(--text-muted)]">
                    {formatBeijingDateTime(s.started_at)}
                  </span>
                  <Badge variant="brand">{MODE_LABELS[s.mode]?.name || s.mode}</Badge>
                  <Badge
                    variant={
                      s.status === "completed"
                        ? "correct"
                        : s.status === "paused"
                        ? "unfamiliar"
                        : "default"
                    }
                  >
                    {s.status === "completed"
                      ? "已完成"
                      : s.status === "paused"
                      ? "已暂停"
                      : "进行中"}
                  </Badge>
                </div>
                <p className="text-[15px] font-semibold text-[var(--text-primary)]">{s.title}</p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  共 {s.planned_count} 题（已完成 {s.completed_count}）· 独立对{" "}
                  <strong className="text-[var(--correct)]">{s.correct_count}</strong> · 错{" "}
                  <strong className="text-[var(--wrong)]">{s.wrong_count}</strong> · 不熟{" "}
                  <strong className="text-[var(--unfamiliar)]">{s.unfamiliar_count}</strong> · 提示{" "}
                  {s.hinted_count} · 独立率{" "}
                  <strong className="text-[var(--text-primary)]">
                    {Number(s.accuracy || 0).toFixed(1)}%
                  </strong>{" "}
                  · 时长 {formatDuration(s.active_duration_seconds)}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {s.status !== "completed" && (
                  <Link href={`/practice/${s.id}`}>
                    <Button size="sm">
                      <PlayCircle className="h-3.5 w-3.5" />
                      继续
                    </Button>
                  </Link>
                )}
                <Link href={`/history/${s.id}`}>
                  <Button variant="outline" size="sm">
                    查看明细
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
