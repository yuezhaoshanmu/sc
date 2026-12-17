"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  User,
} from "lucide-react";
import { LexiLogo } from "@/components/logo";
import { Button, Input } from "@/components/ui/primitives";
import { clearUserClientCache } from "@/lib/client/cache";

type AuthTab = "login" | "register" | "recover";

function AuthCardInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") as AuthTab) || "login";
  const rawRedirect = searchParams.get("redirect") || "/dashboard";
  const redirectTo =
    rawRedirect.startsWith("/") &&
    !rawRedirect.startsWith("//") &&
    rawRedirect !== "/" &&
    rawRedirect !== "/auth"
      ? rawRedirect
      : "/dashboard";

  const [tab, setTab] = useState<AuthTab>(
    initialTab === "register" || initialTab === "recover" ? initialTab : "login"
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryCodeInput, setRecoveryCodeInput] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setError(null);
    setSuccessMsg(null);
  };

  const handleCopyCode = async () => {
    if (!issuedRecoveryCode) return;
    try {
      await navigator.clipboard.writeText(issuedRecoveryCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      if (tab === "login") {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "登录失败");
          return;
        }
        clearUserClientCache();
        if (data.user?.mustChangePassword) {
          router.replace("/settings?forcePasswordChange=1");
        } else {
          router.replace(redirectTo);
        }
        return;
      }

      if (tab === "register") {
        const res = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password, confirmPassword }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "注册失败");
          return;
        }
        clearUserClientCache();
        setIssuedRecoveryCode(data.recoveryCode);
        return;
      }

      if (tab === "recover") {
        const res = await fetch("/api/auth/recover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username,
            recoveryCode: recoveryCodeInput,
            newPassword: password,
            confirmPassword,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "账户恢复失败");
          return;
        }
        setSuccessMsg(data.message);
        setIssuedRecoveryCode(data.newRecoveryCode);
      }
    } catch {
      setError("网络连接异常，请稍后重试");
    } finally {
      setLoading(false);
    }
  };

  if (issuedRecoveryCode) {
    return (
      <div className="w-full max-w-[400px] rounded-2xl lexi-surface p-6 sm:p-7 lexi-enter">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-10 w-10 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-[var(--text-primary)]">
              请保存一次性恢复码
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {tab === "register" ? "注册已完成，仅展示这一次" : "密码已重置，新恢复码已生成"}
            </p>
          </div>
        </div>

        {successMsg && (
          <p className="text-xs text-[var(--correct)] bg-[var(--correct-soft)] rounded-xl px-3.5 py-2.5 mb-4">
            {successMsg}
          </p>
        )}

        <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-4 text-center mb-4">
          <p className="font-mono text-lg font-semibold tracking-wider text-[var(--text-primary)] select-all">
            {issuedRecoveryCode}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopyCode}
            className="mt-3"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[var(--correct)]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "已复制" : "复制恢复码"}
          </Button>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed mb-5">
          忘记密码时可凭此恢复码重设密码，使用一次后自动失效。
        </p>

        <Button
          type="button"
          size="lg"
          className="w-full"
          onClick={() => {
            if (tab === "recover") {
              setIssuedRecoveryCode(null);
              switchTab("login");
              setPassword("");
              setConfirmPassword("");
              setRecoveryCodeInput("");
            } else {
              router.replace(redirectTo);
            }
          }}
        >
          {tab === "recover" ? "前往登录" : "已保存，开始学习"}
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[400px] rounded-2xl lexi-surface p-6 sm:p-7 lexi-enter">
      {/* Brand header */}
      <div className="flex flex-col items-center text-center mb-6">
        <LexiLogo size="md" />
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          {tab === "login"
            ? "欢迎回来，继续今日词库计划"
            : tab === "register"
            ? "仅需用户名和密码，3 秒开启备考"
            : "使用一次性恢复码重置密码"}
        </p>
      </div>

      {/* Instant segmented tab switch */}
      <div
        role="tablist"
        aria-label="账户操作切换"
        className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1 mb-5"
      >
        {(
          [
            { id: "login", label: "登录" },
            { id: "register", label: "注册" },
            { id: "recover", label: "忘记密码" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => switchTab(item.id)}
            className={`h-8 rounded-lg text-[13px] font-medium transition-all duration-150 cursor-pointer ${
              tab === item.id
                ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(16,40,32,0.06)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            用户名
          </label>
          <div className="relative">
            <User className="h-4 w-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={tab === "login" ? "请输入用户名" : "2—20位中英文、数字或下划线"}
              autoComplete="username"
              autoFocus
              required
              className="pl-10"
            />
          </div>
        </div>

        {tab === "recover" && (
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              一次性恢复码
            </label>
            <div className="relative">
              <KeyRound className="h-4 w-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={recoveryCodeInput}
                onChange={(e) => setRecoveryCodeInput(e.target.value)}
                placeholder="LEXI-XXXX-XXXX-XXXX"
                required
                className="pl-10 font-mono"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            {tab === "recover" ? "新密码" : "密码"}
          </label>
          <div className="relative">
            <Lock className="h-4 w-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type={showPwd ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tab === "login" ? "请输入密码" : "至少 8 位字符"}
              autoComplete={tab === "login" ? "current-password" : "new-password"}
              minLength={tab === "login" ? 1 : 8}
              required
              className="pl-10 pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? "隐藏密码" : "显示密码"}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {(tab === "register" || tab === "recover") && (
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              确认密码
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-[var(--text-tertiary)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type={showConfirmPwd ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="请再次输入密码"
                autoComplete="new-password"
                minLength={8}
                required
                className="pl-10 pr-10"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPwd((v) => !v)}
                aria-label={showConfirmPwd ? "隐藏确认密码" : "显示确认密码"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-[var(--wrong-soft)] border border-[var(--wrong)]/20 px-3.5 py-2.5 text-xs text-[var(--wrong)]">
            {error}
          </div>
        )}

        <Button type="submit" size="lg" loading={loading} className="w-full mt-1">
          {tab === "login"
            ? "登录"
            : tab === "register"
            ? "注册并开始学习"
            : "重置密码"}
        </Button>
      </form>

      {/* Compact secondary switch links inside card — zero privacy wall */}
      <div className="mt-4 flex items-center justify-between text-xs text-[var(--text-secondary)]">
        {tab === "login" ? (
          <>
            <button
              type="button"
              onClick={() => switchTab("register")}
              className="hover:text-[var(--brand)] transition-colors cursor-pointer"
            >
              没有账号？注册账号
            </button>
            <button
              type="button"
              onClick={() => switchTab("recover")}
              className="hover:text-[var(--brand)] transition-colors cursor-pointer"
            >
              忘记密码
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => switchTab("login")}
            className="mx-auto hover:text-[var(--brand)] transition-colors cursor-pointer"
          >
            已有账号？直接登录
          </button>
        )}
      </div>
    </div>
  );
}

export function AuthScreen() {
  return (
    <div className="min-h-screen flex flex-col justify-between lexi-auth-bg px-4 py-8">
      <div className="flex-1 flex items-center justify-center">
        <Suspense
          fallback={
            <div className="w-full max-w-[400px] h-[380px] rounded-2xl lexi-surface animate-pulse" />
          }
        >
          <AuthCardInner />
        </Suspense>
      </div>

      {/* Minimal external footer with privacy policy link */}
      <footer className="pt-6 text-center text-xs text-[var(--text-tertiary)] flex items-center justify-center gap-3">
        <span>拾词 Lexi</span>
        <span>·</span>
        <Link
          href="/privacy"
          className="hover:text-[var(--text-secondary)] underline underline-offset-4 transition-colors"
        >
          隐私与数据说明
        </Link>
      </footer>
    </div>
  );
}
