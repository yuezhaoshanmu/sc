"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { LexiLogo } from "@/components/logo";
import { Button, Input } from "@/components/ui/primitives";
import { clearUserClientCache } from "@/lib/client/cache";
import { cn } from "@/lib/utils";

type AuthTab = "login" | "register" | "recover";

export function AuthScreen({ initialTab = "login" }: { initialTab?: AuthTab }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get("redirect");
  const safeRedirect =
    redirectParam &&
    redirectParam.startsWith("/") &&
    !redirectParam.startsWith("//") &&
    redirectParam !== "/" &&
    redirectParam !== "/auth"
      ? redirectParam
      : "/dashboard";

  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const resetMessages = () => {
    setError(null);
    setSuccessMsg(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setSubmitting(true);
    try {
      clearUserClientCache();
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "登录失败，请检查用户名和密码");
        return;
      }
      if (data.mustChangePassword) {
        router.replace("/settings?forcePasswordChange=1");
      } else {
        router.replace(safeRedirect);
      }
    } catch {
      setError("网络连接异常，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (password !== confirmPassword) {
      setError("两次输入的密码不一致");
      return;
    }
    setSubmitting(true);
    try {
      clearUserClientCache();
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          password,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "注册失败");
        return;
      }
      setIssuedRecoveryCode(data.recoveryCode);
      setSuccessMsg("账号创建成功，请妥善保存下方一次性恢复码。");
    } catch {
      setError("网络连接异常，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (password !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim(),
          recoveryCode: recoveryCode.trim(),
          newPassword: password,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "密码重置失败");
        return;
      }
      setIssuedRecoveryCode(data.newRecoveryCode);
      setSuccessMsg(data.message || "密码已重置，请保存新的一次性恢复码。");
    } catch {
      setError("网络连接异常，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const copyCode = async () => {
    if (!issuedRecoveryCode) return;
    await navigator.clipboard.writeText(issuedRecoveryCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="min-h-screen lexi-auth-bg flex flex-col">
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-[400px] lexi-enter">
          {/* Top Brand + Tranquil Lake Illustration (Screen 08) */}
          <div className="flex flex-col items-center">
            <LexiLogo size="md" />
            <div className="relative w-full mt-4 mb-2 overflow-hidden">
              <img
                src="/assets/lexi-lake.svg"
                alt=""
                aria-hidden="true"
                className="w-full h-auto max-h-[140px] object-contain dark:opacity-25 select-none pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-[var(--bg-page)] to-transparent"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[var(--bg-page)] to-transparent"
              />
            </div>
          </div>

          {issuedRecoveryCode ? (
            /* One-time Recovery Code Confirmation */
            <div className="mt-4 space-y-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-6">
              <div className="flex items-start gap-3">
                <ShieldCheck className="h-5 w-5 text-[var(--brand)] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {tab === "register" ? "账号已就绪" : "密码已重置"}
                  </p>
                  <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                    {successMsg}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-4 text-center space-y-2.5">
                <p className="text-[12px] text-[var(--text-secondary)]">
                  一次性账户恢复码（仅展示一次，请截图或抄录）
                </p>
                <p className="font-mono text-lg font-semibold tracking-wider text-[var(--text-primary)] select-all">
                  {issuedRecoveryCode}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={copyCode}>
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[var(--correct)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? "已复制" : "复制恢复码"}
                </Button>
              </div>

              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={() => {
                  if (tab === "register") {
                    router.replace(safeRedirect);
                  } else {
                    setIssuedRecoveryCode(null);
                    setTab("login");
                    setPassword("");
                    setConfirmPassword("");
                    setRecoveryCode("");
                    resetMessages();
                  }
                }}
              >
                {tab === "register" ? "已保存，开始学习" : "返回登录"}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="mt-2">
              {/* Editorial Underline Tabs: 登录 / 注册 (Screen 08) */}
              <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] mb-6">
                {(
                  [
                    { id: "login", label: "登录" },
                    { id: "register", label: "注册" },
                    ...(tab === "recover" ? [{ id: "recover" as const, label: "找回密码" }] : []),
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      resetMessages();
                    }}
                    className={cn(
                      "relative pb-3 text-[15px] transition-colors cursor-pointer",
                      tab === item.id
                        ? "font-semibold text-[var(--brand)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {item.label}
                    {tab === item.id && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 inset-x-0 h-[2px] bg-[var(--brand)] rounded-full"
                      />
                    )}
                  </button>
                ))}
              </div>

              {error && (
                <div className="mb-4 rounded-xl bg-[var(--wrong-soft)] border border-[var(--wrong)]/25 px-3.5 py-2.5 text-[13px] text-[var(--wrong)]">
                  {error}
                </div>
              )}

              {/* Login Form */}
              {tab === "login" && (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      用户名
                    </label>
                    <Input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="输入用户名"
                      autoComplete="username"
                      autoFocus
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      密码
                    </label>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="输入密码"
                        className="pr-10"
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "隐藏密码" : "显示密码"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer p-1"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="pt-2">
                    <Button type="submit" size="lg" loading={submitting} className="w-full">
                      登录并继续
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setTab("recover");
                        resetMessages();
                      }}
                      className="text-[13px] text-[var(--text-secondary)] hover:text-[var(--brand)] transition-colors cursor-pointer py-1"
                    >
                      忘记密码
                    </button>
                  </div>
                </form>
              )}

              {/* Register Form */}
              {tab === "register" && (
                <form onSubmit={handleRegister} className="space-y-4">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      用户名
                    </label>
                    <Input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="2–20 位中英文、数字或下划线"
                      autoComplete="username"
                      autoFocus
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      密码
                    </label>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="至少 8 位字符"
                        className="pr-10"
                        autoComplete="new-password"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "隐藏密码" : "显示密码"}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer p-1"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      确认密码
                    </label>
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="再次输入密码"
                      autoComplete="new-password"
                      required
                    />
                  </div>

                  <div className="pt-2">
                    <Button type="submit" size="lg" loading={submitting} className="w-full">
                      注册并开始
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <p className="text-center text-[13px] text-[var(--text-secondary)] pt-1">
                    已有账号？
                    <button
                      type="button"
                      onClick={() => {
                        setTab("login");
                        resetMessages();
                      }}
                      className="text-[var(--brand)] font-medium hover:underline cursor-pointer ml-1"
                    >
                      直接登录
                    </button>
                  </p>
                </form>
              )}

              {/* Recover Form */}
              {tab === "recover" && (
                <form onSubmit={handleRecover} className="space-y-4">
                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      用户名
                    </label>
                    <Input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="输入用户名"
                      autoFocus
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      一次性恢复码
                    </label>
                    <div className="relative">
                      <KeyRound className="h-4 w-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <Input
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value)}
                        placeholder="LEXI-XXXX-XXXX-XXXX"
                        className="pl-10 font-mono uppercase"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      新密码
                    </label>
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="至少 8 位新密码"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5">
                      确认新密码
                    </label>
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="再次输入新密码"
                      required
                    />
                  </div>

                  <div className="pt-2">
                    <Button type="submit" size="lg" loading={submitting} className="w-full">
                      验证恢复码并重置
                    </Button>
                  </div>

                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setTab("login");
                        resetMessages();
                      }}
                      className="text-[13px] text-[var(--text-secondary)] hover:text-[var(--brand)] cursor-pointer"
                    >
                      返回登录
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </main>

      {/* Quiet Footer outside form */}
      <footer className="py-5 text-center text-[12px] text-[var(--text-tertiary)]">
        <div className="inline-flex items-center gap-3">
          <span>拾词 Lexi</span>
          <span aria-hidden="true">·</span>
          <Link
            href="/privacy"
            className="hover:text-[var(--text-secondary)] underline underline-offset-4 transition-colors"
          >
            隐私与数据说明
          </Link>
        </div>
      </footer>
    </div>
  );
}
