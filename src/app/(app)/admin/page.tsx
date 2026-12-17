"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Info, Trash2 } from "lucide-react";
import { Button, Card, Input, Badge, PageLoading, PageError } from "@/components/ui/primitives";
import { formatDuration } from "@/lib/time";

interface AdminOverviewData {
  stats: {
    totalUsers: number;
    todayNewUsers: number;
    todayActiveUsers: number;
    active7dUsers: number;
    active30dUsers: number;
    onlineUsers: number;
    todayPracticeSeconds: number;
    totalPracticeSeconds: number;
    todaySessionsCompleted: number;
    totalAttempts: number;
    platformAccuracy: number;
  };
  topWrongWords: Array<{
    word_id: number;
    word: string;
    meanings: string;
    phonetic: string;
    original_level: string;
    total_frequency: number;
    total_wrong: number;
    total_unfamiliar: number;
    affected_users: number;
    accuracy: number;
  }>;
  methodology: {
    onlineDefinition: string;
    durationDefinition: string;
  };
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [cleanupMsg, setCleanupMsg] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      const res = await fetch(`/api/admin/overview?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "加载管理员概览失败");
        return;
      }
      setData(json);
    } catch {
      setError("网络异常，无法加载概览");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleCleanupIps = async () => {
    setCleaning(true);
    setCleanupMsg(null);
    try {
      const res = await fetch("/api/admin/cleanup-ips", { method: "POST" });
      const json = await res.json();
      if (res.ok) {
        setCleanupMsg(`已清理 ${json.deletedExpiredLoginLogs} 条超过保留期限的登录 IP 日志（长期学习数据完好无损）。`);
      } else {
        setCleanupMsg(json.error || "清理失败");
      }
    } finally {
      setCleaning(false);
    }
  };

  if (loading) return <PageLoading text="正在聚合全平台真实运行数据..." />;
  if (error || !data) return <PageError message={error || "无法加载概览"} onRetry={loadOverview} />;

  const s = data.stats;

  return (
    <div className="space-y-6">
      {/* Date Filter & Maintenance Bar */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">统计日期范围（北京时间）：</span>
          <Input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-36 h-8 text-xs"
          />
          <span>至</span>
          <Input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-36 h-8 text-xs"
          />
          {(startDate || endDate) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStartDate("");
                setEndDate("");
              }}
            >
              重置全部
            </Button>
          )}
        </div>

        <Button variant="outline" size="sm" loading={cleaning} onClick={handleCleanupIps}>
          <Trash2 className="h-3.5 w-3.5" />
          清理过期 IP 日志
        </Button>
      </Card>

      {cleanupMsg && (
        <div className="rounded-xl bg-[var(--brand-soft)] px-4 py-2.5 text-xs text-[var(--brand)]">
          {cleanupMsg}
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
        {[
          { label: "累计注册用户", value: s.totalUsers, sub: `今日新增 ${s.todayNewUsers} 人` },
          {
            label: "当前在线用户",
            value: s.onlineUsers,
            sub: "最近 90 秒收到有效心跳",
            highlight: true,
          },
          {
            label: "今日活跃用户",
            value: s.todayActiveUsers,
            sub: `近7日 ${s.active7dUsers} · 近30日 ${s.active30dUsers}`,
          },
          {
            label: "今日完成练习次数",
            value: s.todaySessionsCompleted,
            sub: `平台累计答题 ${s.totalAttempts} 题`,
          },
          {
            label: "今日累计有效学习时长",
            value: formatDuration(s.todayPracticeSeconds),
            sub: "仅计入前台活跃练习",
          },
          {
            label: "平台累计有效学习时长",
            value: formatDuration(s.totalPracticeSeconds),
            sub: startDate || endDate ? "当前日期区间内" : "全历史累计",
          },
          {
            label: "平台整体独立正确率",
            value: `${s.platformAccuracy}%`,
            sub: "独立答对 ÷ 总作答数",
          },
          {
            label: "近 30 天活跃用户",
            value: s.active30dUsers,
            sub: `留存活跃覆盖率 ${s.totalUsers > 0 ? Math.round((s.active30dUsers / s.totalUsers) * 100) : 0}%`,
          },
        ].map((kpi) => (
          <Card key={kpi.label} className="p-4 sm:p-5">
            <p className="text-xs text-[var(--text-secondary)]">{kpi.label}</p>
            <p
              className={`mt-1.5 text-2xl font-semibold ${
                kpi.highlight ? "text-[var(--correct)]" : "text-[var(--text-primary)]"
              }`}
            >
              {kpi.value}
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{kpi.sub}</p>
          </Card>
        ))}
      </div>

      {/* Methodology Notice */}
      <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-4 text-xs text-[var(--text-secondary)] space-y-1.5">
        <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
          <Info className="h-4 w-4 text-[var(--brand)]" />
          统计口径说明
        </div>
        <p>• 在线状态：{data.methodology.onlineDefinition}</p>
        <p>• 有效时长：{data.methodology.durationDefinition}</p>
      </div>

      {/* Platform TOP 20 Hardest Words */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          全平台最容易出错单词 TOP 20
        </h2>
        {data.topWrongWords.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
            暂无平台错词统计数据。
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-left text-xs text-[var(--text-secondary)]">
                  <th className="py-2.5 pr-2">排名</th>
                  <th className="py-2.5 px-2">单词 / 音标</th>
                  <th className="py-2.5 px-2">中文释义</th>
                  <th className="py-2.5 px-2 text-center">等级</th>
                  <th className="py-2.5 px-2 text-center">真题频次</th>
                  <th className="py-2.5 px-2 text-center">全平台错次</th>
                  <th className="py-2.5 px-2 text-center">不熟次数</th>
                  <th className="py-2.5 px-2 text-center">涉及人数</th>
                  <th className="py-2.5 pl-2 text-right">独立正确率</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.topWrongWords.map((w, idx) => (
                  <tr key={w.word_id}>
                    <td className="py-2.5 pr-2 font-mono text-xs text-[var(--text-secondary)]">
                      #{idx + 1}
                    </td>
                    <td className="py-2.5 px-2">
                      <span className="font-en font-semibold text-[var(--text-primary)]">{w.word}</span>
                      <span className="font-ipa text-xs text-[var(--brand)] ml-2">/{w.phonetic}/</span>
                    </td>
                    <td className="py-2.5 px-2 text-xs text-[var(--text-secondary)]">{w.meanings}</td>
                    <td className="py-2.5 px-2 text-center">
                      <Badge>{w.original_level}类</Badge>
                    </td>
                    <td className="py-2.5 px-2 text-center text-xs">{w.total_frequency}</td>
                    <td className="py-2.5 px-2 text-center font-semibold text-[var(--wrong)]">
                      {w.total_wrong}
                    </td>
                    <td className="py-2.5 px-2 text-center text-xs text-[var(--unfamiliar)]">
                      {w.total_unfamiliar}
                    </td>
                    <td className="py-2.5 px-2 text-center text-xs">{w.affected_users}</td>
                    <td className="py-2.5 pl-2 text-right text-xs font-medium">{w.accuracy}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
