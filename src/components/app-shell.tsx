"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  BookMarked,
  BookOpen,
  CalendarClock,
  ChevronDown,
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

const DESKTOP_TOP_NAV = [
  { href: "/dashboard", label: "今日", prefetchKey: "dashboard", prefetchUrl: "/api/user/dashboard" },
  { href: "/practice", label: "练习", prefetchKey: "word-state-lite", prefetchUrl: "/api/user/word-state-lite" },
  { href: "/review", label: "复习", prefetchKey: "review", prefetchUrl: "/api/user/review" },
  { href: "/wordbank", label: "词库", prefetchKey: "word-state-lite", prefetchUrl: "/api/user/word-state-lite" },
  { href: "/wrong-words", label: "错词本", prefetchKey: "wrong-words:all", prefetchUrl: "/api/user/wrong-words?filter=all" },
];

const USER_MENU_ITEMS = [
  { href: "/profile", label: "个人中心", icon: User, prefetchKey: "profile", prefetchUrl: "/api/user/profile" },
  { href: "/history", label: "历史记录", icon: History, prefetchKey: "history", prefetchUrl: "/api/practice/sessions?limit=100" },
  { href: "/analytics", label: "学习分析", icon: BarChart3, prefetchKey: "analytics", prefetchUrl: "/api/user/analytics" },
  { href: "/unfamiliar", label: "不熟词汇", icon: HelpCircle, prefetchKey: "unfamiliar:active:unfamiliar_desc", prefetchUrl: "/api/user/unfamiliar?tab=active&sort=unfamiliar_desc" },
  { href: "/favorites", label: "我的收藏", icon: Star, prefetchKey: "favorites", prefetchUrl: "/api/user/favorites" },
  { href: "/settings", label: "个人设置", icon: Settings, prefetchKey: "settings", prefetchUrl: "/api/user/settings" },
];

const MOBILE_BOTTOM_NAV = [
  { href: "/dashboard", label: "今日", icon: Home },
  { href: "/practice", label: "练习", icon: PlayCircle },
  { href: "/review", label: "复习", icon: CalendarClock },
  { href: "/wordbank", label: "词库", icon: BookOpen },
  { href: "/profile", label: "我的", icon: User },
];

export function AppShell({ profile, role, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Bind client cache strictly to current user synchronously before child effects run
  setClientCacheUser(profile.id);

  // Warm the versioned static 3,000-word corpus index lazily during idle time
  useEffect(() => {
    setClientCacheUser(profile.id);
    const timer = window.setTimeout(() => {
      void getStaticCorpusIndex().catch(() => {});
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [profile.id]);

  // Close user menu on outside click or route change
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // Immersive full-focus mode during active word practice (hide top nav & bottom bar)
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
    <div className="min-h-screen bg-[var(--bg-page)] flex flex-col">
      <HeartbeatTracker />

      {/* Top Horizontal Editorial Navigation (Desktop & Mobile) */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-page)]/95 backdrop-blur-sm">
        <div className="w-full max-w-[1136px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Left: Brand */}
          <Link href="/dashboard" className="shrink-0 focus-visible:outline-none">
            <LexiLogo size="sm" />
          </Link>

          {/* Center: Desktop 5-item Primary Navigation */}
          <nav aria-label="主导航" className="hidden md:flex items-center gap-7 h-full">
            {DESKTOP_TOP_NAV.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onMouseEnter={() => prefetchResource(item.prefetchKey, item.prefetchUrl)}
                  className={cn(
                    "relative h-full inline-flex items-center px-1 text-[15px] transition-colors duration-150",
                    active
                      ? "font-medium text-[var(--brand)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  )}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--brand)] rounded-full"
                    />
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Right: Theme Toggle + User Menu ("我的 ⌄") */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              title={resolvedTheme === "dark" ? "切换到浅色模式" : "切换到深色模式"}
              aria-label="切换深浅色主题"
              className="h-10 w-10 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {resolvedTheme === "dark" ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </button>

            <span className="hidden md:block h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

            {/* Desktop & Mobile "我的" Dropdown */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                className="h-10 pl-1.5 pr-2.5 rounded-full inline-flex items-center gap-2 text-[14px] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
              >
                <span className="h-7 w-7 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center text-[12px] font-semibold uppercase">
                  {profile.username.slice(0, 1)}
                </span>
                <span className="hidden sm:inline font-medium">我的</span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 text-[var(--text-tertiary)] transition-transform duration-150",
                    menuOpen && "rotate-180"
                  )}
                />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-52 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-sm py-1.5 z-50 lexi-enter"
                >
                  <div className="px-3.5 py-2 border-b border-[var(--border-subtle)]">
                    <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                      {profile.username}
                    </p>
                    <p className="text-[11px] text-[var(--text-tertiary)] mt-0.5">
                      {role === "admin" ? "超级管理员" : `每日目标 ${profile.daily_goal} 词`}
                    </p>
                  </div>

                  <div className="py-1">
                    {USER_MENU_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          role="menuitem"
                          onMouseEnter={() => prefetchResource(item.prefetchKey, item.prefetchUrl)}
                          className={cn(
                            "flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] transition-colors",
                            isActive(item.href)
                              ? "text-[var(--brand)] bg-[var(--brand-soft)]/60 font-medium"
                              : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          )}
                        >
                          <Icon className="h-4 w-4 text-[var(--text-secondary)]" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}

                    <Link
                      href="/wrong-words"
                      role="menuitem"
                      className="md:hidden flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <BookMarked className="h-4 w-4 text-[var(--text-secondary)]" />
                      <span>错词本</span>
                    </Link>

                    {role === "admin" && (
                      <Link
                        href="/admin"
                        role="menuitem"
                        className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-[var(--brand)] hover:bg-[var(--brand-soft)]/60 font-medium"
                      >
                        <Shield className="h-4 w-4" />
                        <span>管理员后台</span>
                      </Link>
                    )}
                  </div>

                  <div className="border-t border-[var(--border-subtle)] pt-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-[var(--wrong)] hover:bg-[var(--wrong-soft)] transition-colors cursor-pointer text-left"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>退出登录</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Admin First-Login Password Change Alert */}
      {profile.must_change_password && (
        <div className="bg-[var(--unfamiliar-soft)] border-b border-[var(--unfamiliar)]/25 px-4 py-2">
          <div className="max-w-[1136px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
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

      {/* Main Centered Editorial Content Column (1136px max-width) */}
      <main className="flex-1 w-full max-w-[1136px] mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-10 pb-24 md:pb-14">
        {children}
      </main>

      {/* Mobile Bottom Navigation Bar (今日、练习、复习、词库、我的) */}
      <nav
        aria-label="移动端底部导航"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-page)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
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
                  "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors min-h-[44px]",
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
