"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Eye, ShieldAlert } from "lucide-react";
import { Button, Card, Badge, ProgressBar, PageLoading, PageError } from "@/components/ui/primitives";
import {
  AccuracyTrendChart,
  DurationTrendChart,
  type DailyTrendPoint,
} from "@/components/charts/study-charts";
import { LEVEL_LABELS } from "@/lib/constants";
import { formatBeijingDateTime, formatDuration } from "@/lib/time";
import type { WordLevel } from "@/lib/types";

interface AdminUserDetailData {
  user: {
    id: string;
    username: string;
    role: string;
    created_at: string;
    last_login_at: string | null;
    last_active_at: string | null;
    is_online: boolean;
    login_count: number;
    daily_goal: number;
    exam_date: string | null;
    total_site_seconds: number;
    total_practice_seconds: number;
  };
  durations: {
    last7dPracticeSeconds: number;
    last30dPracticeSeconds: number;
    totalPracticeSeconds: number;
    totalSiteSeconds: number;
  };
  levelProgress: Array<{ level: WordLevel; total: number; studied: number; mastered: number }>;
  trend30: Array<{
    date: string;
    label: string;
    practiceSeconds: number;
    siteSeconds: number;
    sessionsCompleted: number;
    attempts: number;
    accuracy: number;
  }>;
  loginLogs: Array<{
    id: string;
    masked_ip: string;
    device_type: string;
    os_name: string;
    browser_name: string;
    browser_version: string;
    logged_in_at: string;
    expires_at: string;
  }>;
}

export default function AdminUserDetailPage() {
  const params = useParams<{ userId: string }>();
  const [data, setData] = useState<AdminUserDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealedIps, setRevealedIps] = useState<Map<string, string> | null>(null);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/admin/users/${params.userId}`);
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "加载用户详情失败");
          return;
        }
        setData(json);
      } catch {
        setError("网络异常，无法加载用户详情");
      } finally {
        setLoading(false);
      }
    })();
  }, [params.userId]);

  const handleRevealFullIp = async () => {
    setRevealing(true);
    try {
      const res = await fetch(`/api/admin/users/${params.userId}/reveal-ip`, {
        method: "POST",
      });
      const json = await res.json();
      if (res.ok) {
        const map = new Map<string, string>(
          (json.logs || []).map((l: { id: string; full_ip: string }) => [l.id, l.full_ip])
        );
        setRevealedIps(map);
      }
    } finally {
      setRevealing(false);
    }
  };

  if (loading) return <PageLoading text="正在加载用户学习与安全审计详情..." />;
  if (error || !data) return <PageError message={error || "未找到该用户"} />;

  const u = data.user;
  const chartPoints: DailyTrendPoint[] = data.trend30.map((d) => ({
    date: d.date,
    label: d.label,
    studiedWords: d.sessionsCompleted,
    attempts: d.attempts,
    correct: 0,
    wrong: 0,
    unfamiliar: 0,
    accuracy: d.accuracy,
    practiceMinutes: Math.round((d.practiceSeconds / 60) * 10) / 10,
  }));

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin/users"
          className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--brand)] mb-2"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回用户管理列表
        </Link>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">{u.username}</h1>
          <Badge variant={u.role === "admin" ? "brand" : "default"}>
            {u.role === "admin" ? "超级管理员" : "普通用户"}
          </Badge>
          <Badge variant={u.is_online ? "correct" : "default"}>
            {u.is_online ? "当前在线" : "离线"}
          </Badge>
        </div>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          用户 ID：<span className="font-mono">{u.id}</span> · 注册时间：{formatBeijingDateTime(u.created_at)} ·
          累计登录 {u.login_count} 次 · 考试目标日：{u.exam_date || "未设置"}
        </p>
      </div>

      {/* Duration KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs text-[var(--text-secondary)]">近 7 天有效学习时长</p>
          <p className="mt-1.5 text-xl font-semibold text-[var(--text-primary)]">
            {formatDuration(data.durations.last7dPracticeSeconds)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[var(--text-secondary)]">近 30 天有效学习时长</p>
          <p className="mt-1.5 text-xl font-semibold text-[var(--text-primary)]">
            {formatDuration(data.durations.last30dPracticeSeconds)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[var(--text-secondary)]">累计有效学习时长</p>
          <p className="mt-1.5 text-xl font-semibold text-[var(--brand)]">
            {formatDuration(data.durations.totalPracticeSeconds)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-[var(--text-secondary)]">累计站内活跃时长</p>
          <p className="mt-1.5 text-xl font-semibold text-[var(--text-primary)]">
            {formatDuration(data.durations.totalSiteSeconds)}
          </p>
        </Card>
      </div>

      {/* Level Mastery */}
      <Card className="p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">各等级词汇掌握进度</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {data.levelProgress.map((lp) => (
            <div key={lp.level} className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-[var(--text-primary)]">
                  {LEVEL_LABELS[lp.level].name}
                </span>
                <span className="text-[var(--text-secondary)]">
                  掌握 {lp.mastered}/{lp.total}
                </span>
              </div>
              <ProgressBar value={lp.mastered} max={lp.total} />
              <p className="text-[11px] text-[var(--text-secondary)]">已学习 {lp.studied} 词</p>
            </div>
          ))}
        </div>
      </Card>

      {/* 30d Trends */}
      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3">
            近 30 天每日有效学习时长 (分钟)
          </h2>
          <DurationTrendChart data={chartPoints} />
        </Card>
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3">
            近 30 天每日独立正确率 (%)
          </h2>
          <AccuracyTrendChart data={chartPoints} />
        </Card>
      </div>

      {/* Login IP & Device History (with Audited Full-IP Reveal) */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              最近登录与设备历史（IP 日志保留 30 天）
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              仅用于账户安全审计与设备兼容性分析，绝不采集密码、恢复码或敏感隐私数据。
            </p>
          </div>
          {!revealedIps ? (
            <Button variant="outline" size="sm" loading={revealing} onClick={handleRevealFullIp}>
              <Eye className="h-3.5 w-3.5" />
              授权查看完整 IP（记入审计日志）
            </Button>
          ) : (
            <Badge variant="brand">
              <ShieldAlert className="h-3.5 w-3.5" />
              完整 IP 已解锁（访问已写入审计日志）
            </Badge>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-left text-[var(--text-secondary)]">
                <th className="py-2.5 pr-3">登录时间（北京时间）</th>
                <th className="py-2.5 px-3">IP 地址</th>
                <th className="py-2.5 px-3">设备类型</th>
                <th className="py-2.5 px-3">操作系统</th>
                <th className="py-2.5 px-3">浏览器及版本</th>
                <th className="py-2.5 pl-3 text-right">日志过期清理日</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {data.loginLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 pr-3 whitespace-nowrap">{formatBeijingDateTime(log.logged_in_at)}</td>
                  <td className="py-2.5 px-3 font-mono text-[var(--text-primary)]">
                    {revealedIps ? revealedIps.get(log.id) || log.masked_ip : log.masked_ip}
                  </td>
                  <td className="py-2.5 px-3">{log.device_type}</td>
                  <td className="py-2.5 px-3">{log.os_name}</td>
                  <td className="py-2.5 px-3">
                    {log.browser_name} {log.browser_version}
                  </td>
                  <td className="py-2.5 pl-3 text-right text-[var(--text-secondary)]">
                    {formatBeijingDateTime(log.expires_at)}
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
