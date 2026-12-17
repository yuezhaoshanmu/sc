"use client";

import React, { useState } from "react";
import Link from "next/link";
import { BarChart3, Download, History, Settings, X } from "lucide-react";
import {
  Button,
  Card,
  Badge,
  ListPageSkeleton,
  PageError,
  EmptyState,
  StaleBanner,
} from "@/components/ui/primitives";
import { PronunciationButton } from "@/components/audio-player";
import { useCachedResource } from "@/lib/client/cache";
import { MASTERY_LABELS } from "@/lib/constants";
import { formatBeijingDate, formatBeijingDateTime, formatDuration } from "@/lib/time";
import type { MasteryLevel, ProfileRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface WrongRankRow {
  rank: number;
  word_id: number;
  word: string;
  meanings: string;
  phonetic: string;
  chinese_pronunciation: string;
  total_frequency: number;
  original_level: string;
  total_attempts: number;
  wrong_count: number;
  unfamiliar_count: number;
  correct_count: number;
  hinted_count: number;
  independent_accuracy: number;
  consecutive_correct: number;
  last_wrong_at: string | null;
  next_review_at: string | null;
  mastery_level: MasteryLevel;
}

interface ProfileResponse {
  profile: ProfileRecord;
  summary: {
    registeredAt: string;
    totalStudyDays: number;
    streakDays: number;
    totalSessions: number;
    completedSessions: number;
    totalPracticeSeconds: number;
    totalSiteSeconds: number;
    totalAttempts: number;
    totalCorrect: number;
    totalWrong: number;
    totalUnfamiliar: number;
    totalHinted: number;
    historicalAccuracy: number;
    studiedWords: number;
    masteredWords: number;
    unmasteredStudiedWords: number;
    remainingUnlearnedWords: number;
    totalCorpusWords: number;
  };
  wrongLeaderboard: WrongRankRow[];
}

export default function ProfilePage() {
  const { data, loading, error, backgroundError, refetch } = useCachedResource<ProfileResponse>(
    "profile",
    "/api/user/profile",
    { staleTimeMs: 30_000 }
  );

  const [timelineWord, setTimelineWord] = useState<{
    word: string;
    meanings: string;
    events: Array<{
      id: string;
      user_answer: string | null;
      result: string;
      answered_at: string;
      question_type: string;
    }>;
  } | null>(null);

  const openTimeline = async (row: WrongRankRow) => {
    const res = await fetch(`/api/words/${row.word_id}`);
    if (res.ok) {
      const json = await res.json();
      setTimelineWord({
        word: row.word,
        meanings: row.meanings,
        events: json.timeline || [],
      });
    }
  };

  if (loading && !data) return <ListPageSkeleton rows={6} />;
  if (error && !data) return <PageError message={error} onRetry={refetch} />;
  if (!data) return null;

  const s = data.summary;

  return (
    <div className="space-y-6 lexi-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            {data.profile.username}
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            注册于 {formatBeijingDate(s.registeredAt)} · 累计学习 {s.totalStudyDays} 天 · 连续打卡{" "}
            {s.streakDays} 天
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link href="/history">
            <Button variant="outline" size="sm">
              <History className="h-3.5 w-3.5" />
              历史记录
            </Button>
          </Link>
          <Link href="/analytics">
            <Button variant="outline" size="sm">
              <BarChart3 className="h-3.5 w-3.5" />
              数据分析
            </Button>
          </Link>
          <Link href="/settings">
            <Button variant="outline" size="sm">
              <Settings className="h-3.5 w-3.5" />
              设置
            </Button>
          </Link>
          <a href="/api/user/export?type=wrong_words">
            <Button variant="secondary" size="sm">
              <Download className="h-3.5 w-3.5" />
              导出错词 CSV
            </Button>
          </a>
        </div>
      </div>

      {backgroundError && <StaleBanner message={backgroundError} onRetry={refetch} />}

      {/* Streamlined Core Metrics Strip */}
      <Card className="p-5 sm:p-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
          <div>
            <p className="text-[12px] text-[var(--text-muted)]">有效学习时长</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {formatDuration(s.totalPracticeSeconds)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              完成 {s.completedSessions} / {s.totalSessions} 轮练习
            </p>
          </div>
          <div>
            <p className="text-[12px] text-[var(--text-muted)]">词库掌握进度</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-[var(--brand)]">
              {s.masteredWords}{" "}
              <span className="text-[13px] font-normal text-[var(--text-muted)]">
                / {s.totalCorpusWords}
              </span>
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              已接触 {s.studiedWords} · 待巩固 {s.unmasteredStudiedWords} · 未学 {s.remainingUnlearnedWords}
            </p>
          </div>
          <div>
            <p className="text-[12px] text-[var(--text-muted)]">历史独立答对率</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              {s.historicalAccuracy}%
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              共 {s.totalAttempts} 题（独立对 {s.totalCorrect} · 提示 {s.totalHinted}）
            </p>
          </div>
          <div>
            <p className="text-[12px] text-[var(--text-muted)]">错词与不熟沉淀</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-[var(--wrong)]">
              {s.totalWrong}{" "}
              <span className="text-[13px] font-normal text-[var(--unfamiliar)]">
                / 不熟 {s.totalUnfamiliar}
              </span>
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
              历史累计永久保留，支持回溯
            </p>
          </div>
        </div>
      </Card>

      {/* Global Cumulative Wrong-Word Leaderboard */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
            累计错词排行榜（{data.wrongLeaderboard.length} 词）
          </h2>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">
            跨日期、跨轮次自动累加；即使后续已掌握，历史错误次数仍永久保留。点击单词可查看完整作答时间线。
          </p>
        </div>

        {data.wrongLeaderboard.length === 0 ? (
          <EmptyState
            title="暂无累计错词记录"
            description="完成练习后，系统会自动为你沉淀每个单词的跨轮次错词与不熟排行榜。"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-[11px] font-medium text-[var(--text-muted)]">
                  <th className="py-2.5 pr-2">排名</th>
                  <th className="py-2.5 px-2">单词 / 音标 / 释义</th>
                  <th className="py-2.5 px-2 text-center">真题</th>
                  <th className="py-2.5 px-2 text-center">总练</th>
                  <th className="py-2.5 px-2 text-center">累计错</th>
                  <th className="py-2.5 px-2 text-center">不熟</th>
                  <th className="py-2.5 px-2 text-center">独立对</th>
                  <th className="py-2.5 px-2 text-center">独立率</th>
                  <th className="py-2.5 px-2 text-center">连对</th>
                  <th className="py-2.5 px-2">最近错误 / 下次复习</th>
                  <th className="py-2.5 pl-2">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.wrongLeaderboard.map((row) => (
                  <tr
                    key={row.word_id}
                    className="hover:bg-[var(--bg-subtle)]/40 transition-colors"
                  >
                    <td className="py-3 pr-2 font-mono text-[11px] text-[var(--text-muted)]">
                      #{row.rank}
                    </td>
                    <td className="py-3 px-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openTimeline(row)}
                          className="font-en font-semibold text-[var(--text-primary)] hover:text-[var(--brand)] cursor-pointer text-left"
                        >
                          {row.word}
                        </button>
                        <PronunciationButton word={row.word} size="sm" />
                      </div>
                      <p className="font-ipa text-[11px] text-[var(--brand)]">
                        /{row.phonetic}/ ·{" "}
                        <span className="text-[var(--text-muted)]">{row.chinese_pronunciation}</span>
                      </p>
                      <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">{row.meanings}</p>
                    </td>
                    <td className="py-3 px-2 text-center text-[12px] font-medium">
                      {row.total_frequency}
                    </td>
                    <td className="py-3 px-2 text-center text-[12px]">{row.total_attempts}</td>
                    <td className="py-3 px-2 text-center font-semibold text-[var(--wrong)]">
                      {row.wrong_count}
                    </td>
                    <td className="py-3 px-2 text-center font-medium text-[var(--unfamiliar)]">
                      {row.unfamiliar_count}
                    </td>
                    <td className="py-3 px-2 text-center font-medium text-[var(--correct)]">
                      {row.correct_count}
                    </td>
                    <td className="py-3 px-2 text-center text-[12px] font-medium">
                      {row.independent_accuracy}%
                    </td>
                    <td className="py-3 px-2 text-center text-[12px]">{row.consecutive_correct}</td>
                    <td className="py-3 px-2 text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                      <p>错：{formatBeijingDateTime(row.last_wrong_at)}</p>
                      <p className="text-[var(--brand)]">
                        复：{formatBeijingDateTime(row.next_review_at)}
                      </p>
                    </td>
                    <td className="py-3 pl-2 whitespace-nowrap">
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-md text-[11px] font-medium",
                          MASTERY_LABELS[row.mastery_level]?.color
                        )}
                      >
                        {MASTERY_LABELS[row.mastery_level]?.label || row.mastery_level}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Word Timeline Modal */}
      {timelineWord && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setTimelineWord(null)}
        >
          <Card
            className="w-full max-w-md max-h-[80vh] overflow-y-auto p-6 space-y-4 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-en text-xl font-bold text-[var(--text-primary)]">
                  {timelineWord.word}
                </h3>
                <p className="text-[12px] text-[var(--text-secondary)]">{timelineWord.meanings}</p>
              </div>
              <button
                type="button"
                onClick={() => setTimelineWord(null)}
                className="p-1 rounded-lg hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              {timelineWord.events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 flex items-center justify-between text-[12px]"
                >
                  <div>
                    <p className="text-[var(--text-muted)]">
                      {formatBeijingDateTime(ev.answered_at)}
                    </p>
                    {ev.user_answer && (
                      <p className="text-[var(--text-primary)] mt-0.5">作答：「{ev.user_answer}」</p>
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
          </Card>
        </div>
      )}
    </div>
  );
}
