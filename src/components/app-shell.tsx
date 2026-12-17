"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  BookMarked,
  BookOpen,
  CalendarClock,
  HelpCircle,
  History,
  Home,
  LogOut,
  Moon,
  PlayCircle,
  Settings,
  Shield,
  Star,
  Sun,
  User,
} from "lucide-react";
import { LexiLogo } from "./logo";
import { useTheme } from "./theme-provider";
import { HeartbeatTracker } from "./heartbeat-tracker";
import {
  clearUserClientCache,
  prefetchResource,
  setClientCacheUser,
} from "@/lib/client/cache";
import { getStaticCorpusIndex } from "@/lib/client/corpus-store";
import { clearUserSyncQueue } from "@/lib/client/practice-sync";
import type { ProfileRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface AppShellProps {
  profile: ProfileRecord;
  role: "user" | "admin";
  children: React.ReactNode;
}

const DESKTOP_NAV_MAIN = [
  { href: "/dashboard", label: "学习首页", icon: Home, prefetchKey: "dashboard", prefetchUrl: "/api/user/dashboard" },
  { href: "/practice", label: "开始练习", icon: PlayCircle, prefetchKey: "word-state-lite", prefetchUrl: "/api/user/word-state-lite" },
  { href: "/review", label: "今日复习", icon: CalendarClock, prefetchKey: "review", prefetchUrl: "/api/user/review" },
  { href: "/wordbank", label: "全部词库", icon: BookOpen, prefetchKey: "word-state-lite", prefetchUrl: "/api/user/word-state-lite" },
  { href: "/wrong-words", label: "错词本", icon: BookMarked, prefetchKey: "wrong-words:all", prefetchUrl: "/api/user/wrong-words?filter=all" },
  { href: "/unfamiliar", label: "不熟词汇", icon: HelpCircle, prefetchKey: "unfamiliar:active:unfamiliar_desc", prefetchUrl: "/api/user/unfamiliar?tab=active&sort=unfamiliar_desc" },
  { href: "/favorites", label: "我的收藏", icon: Star, prefetchKey: "favorites", prefetchUrl: "/api/user/favorites" },
];

const DESKTOP_NAV_PERSONAL = [
  { href: "/profile", label: "个人中心", icon: User, prefetchKey: "profile", prefetchUrl: "/api/user/profile" },
  { href: "/history", label: "历史记录", icon: History, prefetchKey: "history", prefetchUrl: "/api/practice/sessions?limit=100" },
  { href: "/analytics", label: "学习分析", icon: BarChart3, prefetchKey: "analytics", prefetchUrl: "/api/user/analytics" },
  { href: "/settings", label: "个人设置", icon: Settings, prefetchKey: "settings", prefetchUrl: "/api/user/settings" },
];

const MOBILE_BOTTOM_NAV = [
  { href: "/dashboard", label: "首页", icon: Home },
  { href: "/practice", label: "练习", icon: PlayCircle },
  { href: "/wordbank", label: "词库", icon: BookOpen },
  { href: "/wrong-words", label: "错词", icon: BookMarked },
  { href: "/profile", label: "我的", icon: User },
];

export function AppShell({ profile, role, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, toggleTheme } = useTheme();

  // Bind client cache strictly to current user synchronously before child effects run
  setClientCacheUser(profile.id);

  // Warm the versioned static 3,000-word corpus index lazily during browser idle time
  useEffect(() => {
    setClientCacheUser(profile.id);
    const timer = window.setTimeout(() => {
      void getStaticCorpusIndex().catch(() => {});
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [profile.id]);

  // Immersive full-focus mode during active word practice (hide sidebar & bottom nav)
  const isImmersivePractice = /^\/practice\/[0-9a-f-]{36}$/i.test(pathname);

  const handleLogout = async () => {
    clearUserClientCache();
    await clearUserSyncQueue(profile.id).catch(() => {});
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/");
  };

  const isActive = (href: string) =>
    pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));

  if (isImmersivePractice) {
    return (
      <div className="min-h-screen bg-[var(--bg-page)]">
        <HeartbeatTracker />
        {children}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-page)] flex">
      <HeartbeatTracker />

      {/* Desktop Left Fixed Sidebar — Calm, Linear/Notion-inspired */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[232px] lg:fixed lg:inset-y-0 border-r border-[var(--border-subtle)] bg-[var(--bg-card)]/95 z-30">
        <div className="h-16 px-5 flex items-center justify-between">
          <Link href="/dashboard" className="focus-visible:outline-none">
            <LexiLogo size="sm" />
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            title={resolvedTheme === "dark" ? "切换到浅色模式" : "切换到深色模式"}
            aria-label="切换深浅色主题"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-6">
          <div>
            <p className="px-3 mb-2 text-[11px] font-medium tracking-wider text-[var(--text-tertiary)]">
              背词学习
            </p>
            <div className="space-y-0.5">
              {DESKTOP_NAV_MAIN.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onMouseEnter={() => prefetchResource(item.prefetchKey, item.prefetchUrl)}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] font-medium transition-colors duration-150",
                      active
                        ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[var(--brand)]" : "opacity-80")} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            <p className="px-3 mb-2 text-[11px] font-medium tracking-wider text-[var(--text-tertiary)]">
              成长复盘
            </p>
            <div className="space-y-0.5">
              {DESKTOP_NAV_PERSONAL.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onMouseEnter={() => prefetchResource(item.prefetchKey, item.prefetchUrl)}
                    className={cn(
                      "flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] font-medium transition-colors duration-150",
                      active
                        ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]"
                    )}
                  >
                    <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[var(--brand)]" : "opacity-80")} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {role === "admin" && (
            <div>
              <p className="px-3 mb-2 text-[11px] font-medium tracking-wider text-[var(--text-tertiary)]">
                系统管理
              </p>
              <Link
                href="/admin"
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] font-medium transition-colors duration-150",
                  isActive("/admin")
                    ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/80 hover:text-[var(--text-primary)]"
                )}
              >
                <Shield className="h-4 w-4 shrink-0" />
                <span>管理员后台</span>
              </Link>
            </div>
          )}
        </nav>

        {/* Quiet User Footer */}
        <div className="p-3 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl hover:bg-[var(--bg-subtle)]/70 transition-colors">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center text-xs font-semibold shrink-0 uppercase">
                {profile.username.slice(0, 1)}
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  {profile.username}
                </p>
                <p className="text-[11px] text-[var(--text-tertiary)]">
                  {role === "admin" ? "超级管理员" : `每日目标 ${profile.daily_goal} 词`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="退出登录"
              aria-label="退出登录"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-tertiary)] hover:text-[var(--wrong)] hover:bg-[var(--bg-card)] transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-[232px] flex flex-col min-w-0">
        {/* Mobile Top Bar */}
        <header className="lg:hidden sticky top-0 z-20 h-14 px-4 flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-card)]/95 backdrop-blur-sm">
          <Link href="/dashboard">
            <LexiLogo size="sm" />
          </Link>
          <div className="flex items-center gap-1">
            {role === "admin" && (
              <Link
                href="/admin"
                className="h-8 px-2.5 rounded-lg text-xs font-medium bg-[var(--brand-soft)] text-[var(--brand)] inline-flex items-center gap-1 mr-0.5"
              >
                <Shield className="h-3.5 w-3.5" />
                后台
              </Link>
            )}
            <Link
              href="/review"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              aria-label="今日复习"
            >
              <CalendarClock className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="切换深浅色模式"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              href="/settings"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              aria-label="个人设置"
            >
              <Settings className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              title="退出登录"
              aria-label="退出登录"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--wrong)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Admin First-Login Password Change Alert */}
        {profile.must_change_password && (
          <div className="bg-[var(--unfamiliar-soft)] border-b border-[var(--unfamiliar)]/25 px-4 py-2">
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[var(--text-primary)]">
                <AlertTriangle className="h-3.5 w-3.5 text-[var(--unfamiliar)] shrink-0" />
                <span>您正在使用初始化密码登录，为保障安全请尽快修改密码。</span>
              </div>
              <Link
                href="/settings?forcePasswordChange=1"
                className="font-medium text-[var(--brand)] underline underline-offset-2"
              >
                立即修改
              </Link>
            </div>
          </div>
        )}

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 lg:pb-12">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (首页、练习、词库、错词、我的) */}
      <nav
        aria-label="移动端底部导航"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-card)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-15">
          {MOBILE_BOTTOM_NAV.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors",
                  active ? "text-[var(--brand)]" : "text-[var(--text-tertiary)]"
                )}
              >
                <Icon className={cn("h-[19px] w-[19px]", active && "stroke-[2.2]")} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
