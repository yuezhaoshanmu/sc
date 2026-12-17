"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { Card, Input, Badge, PageLoading, PageError, EmptyState } from "@/components/ui/primitives";
import { formatBeijingDateTime, formatDuration } from "@/lib/time";

interface AdminUserRow {
  id: string;
  username: string;
  role: string;
  created_at: string;
  last_login_at: string | null;
  last_active_at: string | null;
  is_online: boolean;
  is_active_today: boolean;
  masked_ip: string;
  device_type: string;
  os_name: string;
  browser: string;
  login_count: number;
  today_active_seconds: number;
  total_site_seconds: number;
  total_practice_seconds: number;
  total_attempts: number;
  total_sessions: number;
  studied_words: number;
  mastered_words: number;
  accuracy: number;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("created_desc");
  const [status, setStatus] = useState("all");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams({ sort, status });
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/admin/users?${sp.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "加载用户列表失败");
        return;
      }
      setUsers(json.users || []);
    } catch {
      setError("网络异常，无法加载用户列表");
    } finally {
      setLoading(false);
    }
  }, [q, sort, status]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadUsers();
    }, 180);
    return () => clearTimeout(t);
  }, [loadUsers]);

  return (
    <div className="space-y-5">
      <Card className="p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="按用户名或用户 ID 搜索..."
            className="pl-10"
          />
        </div>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-10 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-xs"
        >
          <option value="all">活跃状态：全部用户</option>
          <option value="online">当前在线（90s内心跳）</option>
          <option value="active_today">今日活跃</option>
          <option value="inactive">今日未活跃</option>
        </select>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="h-10 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-xs"
        >
          <option value="created_desc">按注册时间降序</option>
          <option value="last_login_desc">按最近登录时间降序</option>
          <option value="duration_desc">按累计学习时长降序</option>
          <option value="mastered_desc">按掌握单词数降序</option>
        </select>
      </Card>

      <p className="text-xs text-[var(--text-secondary)]">
        隐私保护：列表中登录 IP 默认脱敏展示；如需安全审计可在用户详情页授权查看完整 IP（操作自动写入管理员审计日志）。系统绝不展示任何用户的密码或恢复码。
      </p>

      {loading ? (
        <PageLoading text="正在加载注册用户列表..." />
      ) : error ? (
        <PageError message={error} onRetry={loadUsers} />
      ) : users.length === 0 ? (
        <Card>
          <EmptyState title="暂无匹配用户" />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[var(--bg-subtle)]/70 border-b border-[var(--border-subtle)] text-left text-[var(--text-secondary)] whitespace-nowrap">
                  <th className="py-3 pl-4 pr-2">用户名 / ID / 角色</th>
                  <th className="py-3 px-2">状态</th>
                  <th className="py-3 px-2">注册 / 登录 / 活跃时间</th>
                  <th className="py-3 px-2">脱敏 IP / 设备 / 系统 / 浏览器</th>
                  <th className="py-3 px-2 text-right">登录次</th>
                  <th className="py-3 px-2 text-right">今日 / 站内 / 练习时长</th>
                  <th className="py-3 px-2 text-right">答题 / 轮次</th>
                  <th className="py-3 px-2 text-right">已学 / 掌握</th>
                  <th className="py-3 px-2 text-right">正确率</th>
                  <th className="py-3 pr-4 pl-2 text-right">详情</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-[var(--bg-subtle)]/40 transition-colors">
                    <td className="py-3 pl-4 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-sm text-[var(--text-primary)]">
                          {u.username}
                        </span>
                        <Badge variant={u.role === "admin" ? "brand" : "default"}>
                          {u.role === "admin" ? "管理员" : "普通用户"}
                        </Badge>
                      </div>
                      <p className="font-mono text-[10px] text-[var(--text-secondary)] mt-0.5">
                        {u.id.slice(0, 12)}…
                      </p>
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap">
                      {u.is_online ? (
                        <Badge variant="correct">在线</Badge>
                      ) : (
                        <Badge>离线</Badge>
                      )}
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap text-[var(--text-secondary)]">
                      <p>注：{formatBeijingDateTime(u.created_at)}</p>
                      <p>登：{formatBeijingDateTime(u.last_login_at)}</p>
                      <p>活：{formatBeijingDateTime(u.last_active_at)}</p>
                    </td>
                    <td className="py-3 px-2 whitespace-nowrap text-[var(--text-secondary)]">
                      <p className="font-mono text-[var(--text-primary)]">{u.masked_ip}</p>
                      <p>
                        {u.device_type} · {u.os_name} · {u.browser}
                      </p>
                    </td>
                    <td className="py-3 px-2 text-right">{u.login_count}</td>
                    <td className="py-3 px-2 text-right whitespace-nowrap text-[var(--text-secondary)]">
                      <p>今：{formatDuration(u.today_active_seconds)}</p>
                      <p>站：{formatDuration(u.total_site_seconds)}</p>
                      <p className="text-[var(--brand)] font-medium">
                        练：{formatDuration(u.total_practice_seconds)}
                      </p>
                    </td>
                    <td className="py-3 px-2 text-right whitespace-nowrap">
                      <p className="font-medium text-[var(--text-primary)]">{u.total_attempts} 题</p>
                      <p className="text-[var(--text-secondary)]">{u.total_sessions} 轮</p>
                    </td>
                    <td className="py-3 px-2 text-right whitespace-nowrap">
                      <p>{u.studied_words} 学过</p>
                      <p className="text-[var(--correct)] font-medium">{u.mastered_words} 掌握</p>
                    </td>
                    <td className="py-3 px-2 text-right font-semibold">{u.accuracy}%</td>
                    <td className="py-3 pr-4 pl-2 text-right">
                      <Link
                        href={`/admin/users/${u.id}`}
                        className="inline-flex items-center gap-0.5 text-[var(--brand)] font-medium hover:underline"
                      >
                        详情
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
