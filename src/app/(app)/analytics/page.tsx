"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { Download } from "lucide-react";
import {
  Button,
  Card,
  Badge,
  ListPageSkeleton,
  PageError,
  Skeleton,
  StaleBanner,
} from "@/components/ui/primitives";
import { useCachedResource } from "@/lib/client/cache";
import type { DailyTrendPoint } from "@/components/charts/study-charts";
import { cn } from "@/lib/utils";

// Lazy-load all Recharts visual components to keep bundle lean & navigation instant
const StudyWordsChart = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.StudyWordsChart),
  { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> }
);
const AccuracyTrendChart = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.AccuracyTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> }
);
const DurationTrendChart = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.DurationTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> }
);
const SimplePercentBarChart = dynamic(
  () => import("@/components/charts/study-charts").then((m) => m.SimplePercentBarChart),
  { ssr: false, loading: () => <Skeleton className="h-56 w-full" /> }
);

interface AnalyticsResponse {
  trend7: DailyTrendPoint[];
  trend30: DailyTrendPoint[];
  topMisspelled: Array<{
    word_id: number;
    word: string;
    meanings: string;
    total_frequency: number;
    spelling_wrong_count: number;
  }>;
  topHighFreqWrong: Array<{
    word_id: number;
    word: string;
    meanings: string;
    total_frequency: number;
    wrong_count: number;
    accuracy: number;
  }>;
  topUnfamiliar: Array<{
    word_id: number;
    word: string;
    meanings: string;
    total_frequency: number;
    unfamiliar_count: number;
  }>;
  levelMastery: Array<{
    level: string;
    total: number;
    studied: number;
    mastered: number;
    masteryRate: number;
  }>;
  directionComparison: Array<{
    name: string;
    attempts: number;
    correct: number;
    accuracy: number;
  }>;
}

export default function AnalyticsPage() {
  const [range, setRange] = useState<"7d" | "30d">("30d");
  const { data, loading, error, backgroundError, refetch } = useCachedResource<AnalyticsResponse>(
    "analytics",
    "/api/user/analytics",
    { staleTimeMs: 45_000 }
  );

  if (loading && !data) return <ListPageSkeleton rows={6} />;
  if (error && !data) return <PageError message={error} onRetry={refetch} />;
  if (!data) return null;

  const trend = range === "7d" ? data.trend7 : data.trend30;

  return (
    <div className="space-y-6 lexi-enter">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            学习数据分析
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1">
            基于真实作答与有效学习时长，洞察拼写薄弱点、高频失分词与双向正确率差距。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-1">
            {(["7d", "30d"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={cn(
                  "px-3 py-1 rounded-lg text-[12px] font-medium cursor-pointer transition-colors",
                  range === r
                    ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)]"
                )}
              >
                最近 {r === "7d" ? "7 天" : "30 天"}
              </button>
            ))}
          </div>
          <a href="/api/user/export?type=records">
            <Button variant="outline" size="sm">
              <Download className="h-3.5 w-3.5" />
              导出记录
            </Button>
          </a>
          <a href="/api/user/export?type=wrong_words">
            <Button variant="outline" size="sm">
              <Download className="h-3.5 w-3.5" />
              导出错词本
            </Button>
          </a>
        </div>
      </div>

      {backgroundError && <StaleBanner message={backgroundError} onRetry={refetch} />}

      {/* Main Trend Charts */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-5">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
            学习词数与错词趋势
          </h2>
          <StudyWordsChart data={trend} />
        </Card>
        <Card className="p-5">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
            独立正确率变化 (%)
          </h2>
          <AccuracyTrendChart data={trend} />
        </Card>
        <Card className="p-5">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)] mb-3">
            每日有效时长 (分钟)
          </h2>
          <DurationTrendChart data={trend} />
        </Card>
      </div>

      {/* Level Mastery & Direction Comparison */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-5">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)] mb-4">
            各词汇等级掌握率 (%)
          </h2>
          <SimplePercentBarChart
            data={data.levelMastery}
            xKey="level"
            dataKey="masteryRate"
            name="掌握率(%)"
            color="var(--brand)"
            maxBarSize={36}
          />
        </Card>

        <Card className="p-5">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)] mb-4">
            中译英 / 英译中 / 听音 正确率对比
          </h2>
          <SimplePercentBarChart
            data={data.directionComparison}
            xKey="name"
            dataKey="accuracy"
            name="独立正确率(%)"
            color="var(--correct)"
            maxBarSize={42}
          />
        </Card>
      </div>

      {/* Three TOP 20 Diagnostic Lists */}
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
            最容易拼错单词 TOP 20
          </h2>
          {data.topMisspelled.length === 0 ? (
            <p className="text-[12px] text-[var(--text-muted)] py-6 text-center">暂无拼写错误数据</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
              {data.topMisspelled.map((item, idx) => (
                <div key={item.word_id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[var(--text-muted)] mr-2">{idx + 1}.</span>
                    <span className="font-en font-semibold text-[var(--text-primary)]">
                      {item.word}
                    </span>
                    <p className="text-[var(--text-secondary)] truncate pl-5">{item.meanings}</p>
                  </div>
                  <Badge variant="wrong">拼错 {item.spelling_wrong_count} 次</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
            高频词错次最多 TOP 20
          </h2>
          {data.topHighFreqWrong.length === 0 ? (
            <p className="text-[12px] text-[var(--text-muted)] py-6 text-center">暂无高频错词数据</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
              {data.topHighFreqWrong.map((item, idx) => (
                <div key={item.word_id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[var(--text-muted)] mr-2">{idx + 1}.</span>
                    <span className="font-en font-semibold text-[var(--text-primary)]">
                      {item.word}
                    </span>
                    <span className="ml-1.5 text-[11px] text-[var(--brand)]">
                      ({item.total_frequency}次真题)
                    </span>
                    <p className="text-[var(--text-secondary)] truncate pl-5">{item.meanings}</p>
                  </div>
                  <Badge variant="wrong">错 {item.wrong_count} 次</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">
            不熟次数最多 TOP 20
          </h2>
          {data.topUnfamiliar.length === 0 ? (
            <p className="text-[12px] text-[var(--text-muted)] py-6 text-center">暂无不熟词数据</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] text-[12px]">
              {data.topUnfamiliar.map((item, idx) => (
                <div key={item.word_id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-[var(--text-muted)] mr-2">{idx + 1}.</span>
                    <span className="font-en font-semibold text-[var(--text-primary)]">
                      {item.word}
                    </span>
                    <p className="text-[var(--text-secondary)] truncate pl-5">{item.meanings}</p>
                  </div>
                  <Badge variant="unfamiliar">不熟 {item.unfamiliar_count} 次</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
