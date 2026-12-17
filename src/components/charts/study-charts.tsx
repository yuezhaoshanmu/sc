"use client";

import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { formatDuration } from "@/lib/time";

export interface DailyTrendPoint {
  date: string;
  label: string;
  studiedWords: number;
  attempts: number;
  correct: number;
  wrong: number;
  unfamiliar: number;
  accuracy: number;
  practiceMinutes: number;
}

export function StudyWordsChart({ data }: { data: DailyTrendPoint[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
            allowDecimals={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-subtle)",
              borderRadius: 12,
              fontSize: 12,
              color: "var(--text-primary)",
            }}
            formatter={(value: number, name: string) => [
              name === "studiedWords" ? `${value} 词` : `${value} 题`,
              name === "studiedWords" ? "学习词数" : "错词数",
            ]}
          />
          <Bar dataKey="studiedWords" fill="var(--brand)" radius={[6, 6, 0, 0]} maxBarSize={24} />
          <Bar dataKey="wrong" fill="var(--wrong)" radius={[6, 6, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AccuracyTrendChart({ data }: { data: DailyTrendPoint[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
            unit="%"
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-subtle)",
              borderRadius: 12,
              fontSize: 12,
              color: "var(--text-primary)",
            }}
            formatter={(value: number) => [`${value}%`, "独立正确率"]}
          />
          <Line
            type="monotone"
            dataKey="accuracy"
            stroke="var(--correct)"
            strokeWidth={2.5}
            dot={{ r: 3, fill: "var(--correct)" }}
            activeDot={{ r: 5 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DurationTrendChart({ data }: { data: DailyTrendPoint[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
            unit="分"
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-subtle)",
              borderRadius: 12,
              fontSize: 12,
              color: "var(--text-primary)",
            }}
            formatter={(value: number) => [`${value} 分钟`, "有效学习时长"]}
          />
          <Area
            type="monotone"
            dataKey="practiceMinutes"
            stroke="var(--brand)"
            fill="var(--brand-soft)"
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimplePercentBarChart({
  data,
  dataKey,
  xKey,
  name,
  color = "var(--brand)",
  maxBarSize = 36,
}: {
  data: Array<Record<string, string | number>>;
  dataKey: string;
  xKey: string;
  name: string;
  color?: string;
  maxBarSize?: number;
}) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" vertical={false} />
          <XAxis
            dataKey={xKey}
            tick={{ fontSize: 12, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            unit="%"
            tick={{ fontSize: 11, fill: "var(--text-secondary)" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--bg-card)",
              borderColor: "var(--border-subtle)",
              borderRadius: 12,
              fontSize: 12,
              color: "var(--text-primary)",
            }}
          />
          <Bar dataKey={dataKey} name={name} fill={color} radius={[6, 6, 0, 0]} maxBarSize={maxBarSize} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface HeatmapDay {
  date: string;
  count: number;
  attempts: number;
  practiceSeconds: number;
  level: number; // 0..4
}

export function StudyHeatmap({ data }: { data: HeatmapDay[] }) {
  // Group into 20 columns of 7 days (140 days total)
  const weeks: HeatmapDay[][] = [];
  for (let i = 0; i < data.length; i += 7) {
    weeks.push(data.slice(i, i + 7));
  }

  const levelBg = (lvl: number) => {
    switch (lvl) {
      case 1:
        return "bg-[#176B5B]/25 dark:bg-[#55C5A5]/25";
      case 2:
        return "bg-[#176B5B]/50 dark:bg-[#55C5A5]/50";
      case 3:
        return "bg-[#176B5B]/75 dark:bg-[#55C5A5]/75";
      case 4:
        return "bg-[#176B5B] dark:bg-[#55C5A5]";
      default:
        return "bg-[var(--bg-subtle)]";
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-1.5">
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="flex flex-col gap-1.5">
              {week.map((day) => (
                <div
                  key={day.date}
                  title={`${day.date} · 学习 ${day.count} 词 · 作答 ${day.attempts} 题 · 有效时长 ${formatDuration(day.practiceSeconds)}`}
                  className={`h-3.5 w-3.5 rounded-[4px] transition-colors ${levelBg(day.level)}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
        <span>最近 {data.length} 天学习打卡记录（北京时间）</span>
        <div className="flex items-center gap-1">
          <span>少</span>
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`h-3 w-3 rounded-[3px] inline-block ${levelBg(l)}`} />
          ))}
          <span>多</span>
        </div>
      </div>
    </div>
  );
}
