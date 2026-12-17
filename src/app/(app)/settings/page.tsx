"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronRight, Copy, KeyRound, Lock, LogOut, Save, ShieldCheck } from "lucide-react";
import { Button, Card, Input, ListPageSkeleton } from "@/components/ui/primitives";
import { useTheme } from "@/components/theme-provider";
import { clearUserClientCache, invalidateCacheKeys, useCachedResource } from "@/lib/client/cache";

interface SettingsApiResponse {
  profile?: {
    daily_goal?: number;
    exam_date?: string | null;
  };
  settings?: {
    audio_accent?: "en-US" | "en-GB";
    audio_rate?: number;
    auto_play_audio?: boolean;
    theme?: "light" | "dark" | "system";
    mastery_rules?: {
      minDistinctDays?: number;
      minRecentIndependent?: number;
      requireBothDirections?: boolean;
    };
  };
}

function SettingsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const forcePasswordChange = searchParams.get("forcePasswordChange") === "1";
  const { theme, setTheme } = useTheme();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    clearUserClientCache();
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/");
  };

  const { data: settingsData, loading } = useCachedResource<SettingsApiResponse>(
    "settings",
    "/api/user/settings",
    { staleTimeMs: 30_000 }
  );

  const [hydrated, setHydrated] = useState(false);
  const [dailyGoal, setDailyGoal] = useState(50);
  const [examDate, setExamDate] = useState("");
  const [audioAccent, setAudioAccent] = useState<"en-US" | "en-GB">("en-US");
  const [audioRate, setAudioRate] = useState(0.9);
  const [autoPlayAudio, setAutoPlayAudio] = useState(true);
  const [minDistinctDays, setMinDistinctDays] = useState(3);
  const [minRecentIndependent, setMinRecentIndependent] = useState(3);
  const [requireBothDirections, setRequireBothDirections] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Recovery code (fetched non-blockingly)
  const [codeHint, setCodeHint] = useState<string | null>(null);
  const [freshCode, setFreshCode] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!settingsData || hydrated) return;
    setDailyGoal(settingsData.profile?.daily_goal ?? 50);
    setExamDate(settingsData.profile?.exam_date ?? "");
    setAudioAccent(settingsData.settings?.audio_accent || "en-US");
    setAudioRate(Number(settingsData.settings?.audio_rate || 0.9));
    setAutoPlayAudio(settingsData.settings?.auto_play_audio ?? true);
    if (settingsData.settings?.mastery_rules) {
      setMinDistinctDays(settingsData.settings.mastery_rules.minDistinctDays ?? 3);
      setMinRecentIndependent(settingsData.settings.mastery_rules.minRecentIndependent ?? 3);
      setRequireBothDirections(settingsData.settings.mastery_rules.requireBothDirections ?? true);
    }
    setHydrated(true);
  }, [settingsData, hydrated]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/recovery-code")
      .then((res) => (res.ok ? res.json() : null))
      .then((r) => {
        if (active && r?.codeHint) setCodeHint(r.codeHint);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    setPrefsMsg(null);
    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          daily_goal: Number(dailyGoal),
          exam_date: examDate ? examDate : null,
          audio_accent: audioAccent,
          audio_rate: Number(audioRate),
          auto_play_audio: autoPlayAudio,
          theme,
          mastery_rules: {
            minDistinctDays: Number(minDistinctDays),
            minRecentIndependent: Number(minRecentIndependent),
            requireBothDirections,
          },
        }),
      });
      if (res.ok) {
        setPrefsMsg("学习设置已保存并同步");
        invalidateCacheKeys(["settings", "dashboard", "word-state-lite"]);
      } else {
        setPrefsMsg("保存失败，请检查输入");
      }
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPwd(true);
    setPwdMsg(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await res.json();
      if (res.ok) {
        setPwdMsg({ ok: true, text: "密码修改成功" });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      } else {
        setPwdMsg({ ok: false, text: data.error || "修改失败" });
      }
    } finally {
      setChangingPwd(false);
    }
  };

  const handleRegenerateCode = async () => {
    setRegenerating(true);
    try {
      const res = await fetch("/api/auth/recovery-code", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setFreshCode(data.recoveryCode);
        setCodeHint(data.codeHint);
      }
    } finally {
      setRegenerating(false);
    }
  };

  if (loading && !settingsData) return <ListPageSkeleton rows={5} />;

  return (
    <div className="space-y-6 max-w-3xl lexi-enter">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
          个人设置
        </h1>
        <p className="text-[13px] text-[var(--text-secondary)] mt-1">
          管理目标考试日期、每日背词计划、发音偏好、外观主题以及密码与恢复码。
        </p>
      </div>

      {forcePasswordChange && (
        <div className="rounded-2xl bg-[var(--unfamiliar-soft)] border border-[var(--unfamiliar)]/40 p-4 text-[13px] text-[var(--text-primary)]">
          <strong>安全提示：</strong>您正在使用初始管理员密码登录，请在下方「修改密码」区域设置新的强密码。
        </div>
      )}

      {/* Study & Appearance Settings */}
      <Card className="p-6">
        <form onSubmit={handleSaveSettings} className="space-y-5">
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">学习目标与发音设置</h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1.5">
                每日学习目标（词）
              </label>
              <Input
                type="number"
                min={5}
                max={500}
                value={dailyGoal}
                onChange={(e) => setDailyGoal(Number(e.target.value))}
              />
            </div>

            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1.5">
                江西专升本目标考试日期（选填）
              </label>
              <div className="flex gap-2">
                <Input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                />
                {examDate && (
                  <Button type="button" variant="outline" size="sm" onClick={() => setExamDate("")}>
                    清空
                  </Button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1.5">
                默认英文发音口音
              </label>
              <select
                value={audioAccent}
                onChange={(e) => setAudioAccent(e.target.value as "en-US" | "en-GB")}
                className="w-full h-11 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3 text-[13px]"
              >
                <option value="en-US">美式英语（默认）</option>
                <option value="en-GB">英式英语</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1.5">
                默认播放语速：{audioRate.toFixed(2)}x
              </label>
              <input
                type="range"
                min={0.6}
                max={1.2}
                step={0.05}
                value={audioRate}
                onChange={(e) => setAudioRate(Number(e.target.value))}
                className="w-full accent-[var(--brand)] mt-2.5"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="flex items-center gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={autoPlayAudio}
                onChange={(e) => setAutoPlayAudio(e.target.checked)}
                className="accent-[var(--brand)]"
              />
              切题时自动播放读音
            </label>

            <div className="flex items-center gap-2 text-[12px]">
              <span className="text-[var(--text-secondary)]">外观主题：</span>
              {(
                [
                  { id: "light", label: "浅色" },
                  { id: "dark", label: "深色" },
                  { id: "system", label: "跟随系统" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  className={`px-2.5 py-1 rounded-lg border cursor-pointer transition-colors ${
                    theme === t.id
                      ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Mastery Rules Customization */}
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <p className="text-[12px] font-semibold text-[var(--text-primary)]">
              单词「已掌握」判定规则
            </p>
            <div className="grid sm:grid-cols-3 gap-3 text-[12px]">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">最少独立答对天数</label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={minDistinctDays}
                  onChange={(e) => setMinDistinctDays(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">
                  最近连续独立答对次数
                </label>
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={minRecentIndependent}
                  onChange={(e) => setMinRecentIndependent(Number(e.target.value))}
                />
              </div>
              <div className="flex items-end pb-2.5">
                <label className="flex items-center gap-2 cursor-pointer text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={requireBothDirections}
                    onChange={(e) => setRequireBothDirections(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  要求完成中英双向测试
                </label>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {prefsMsg ? (
              <span className="text-[12px] text-[var(--correct)]">{prefsMsg}</span>
            ) : (
              <span />
            )}
            <Button type="submit" loading={savingPrefs}>
              <Save className="h-4 w-4" />
              保存设置
            </Button>
          </div>
        </form>
      </Card>

      {/* Password Change */}
      <Card className="p-6">
        <form onSubmit={handleChangePassword} className="space-y-4">
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Lock className="h-4 w-4 text-[var(--brand)]" />
            修改登录密码
          </h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">当前密码</label>
              <Input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">
                新密码（≥8位）
              </label>
              <Input
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-[12px] text-[var(--text-secondary)] mb-1">
                确认新密码
              </label>
              <Input
                type="password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
          </div>
          {pwdMsg && (
            <p
              className={`text-[12px] ${
                pwdMsg.ok ? "text-[var(--correct)]" : "text-[var(--wrong)]"
              }`}
            >
              {pwdMsg.text}
            </p>
          )}
          <Button type="submit" variant="outline" loading={changingPwd}>
            确认修改密码
          </Button>
        </form>
      </Card>

      {/* One-time Recovery Code Management */}
      <Card className="p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[var(--brand)]" />
              一次性账户恢复码
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)] mt-1">
              如果您忘记了之前保存的恢复码，可以立即重新生成；生成后旧恢复码立即作废。
            </p>
          </div>
          <Button variant="outline" size="sm" loading={regenerating} onClick={handleRegenerateCode}>
            重新生成
          </Button>
        </div>

        {codeHint && !freshCode && (
          <p className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[var(--correct)]" />
            当前有效恢复码摘要：<span className="font-mono text-[var(--text-primary)]">{codeHint}</span>
          </p>
        )}

        {freshCode && (
          <div className="rounded-xl bg-[var(--bg-subtle)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[12px] text-[var(--text-secondary)]">
                新的一次性恢复码（仅本次明文展示，请立刻抄录）：
              </p>
              <p className="font-mono text-base font-semibold text-[var(--text-primary)] mt-1 select-all">
                {freshCode}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                navigator.clipboard.writeText(freshCode);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[var(--correct)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? "已复制" : "复制"}
            </Button>
          </div>
        )}
      </Card>

      {/* Privacy Policy Entry */}
      <Link
        href="/privacy"
        className="flex items-center justify-between rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-5 py-4 hover:border-[var(--brand)]/40 transition-colors"
      >
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-4 w-4 text-[var(--brand)]" />
          <div>
            <p className="text-[13px] font-medium text-[var(--text-primary)]">
              隐私政策与安全说明
            </p>
            <p className="text-[12px] text-[var(--text-secondary)]">
              查看登录日志、设备类型、学习时长与数据隔离的完整说明
            </p>
          </div>
        </div>
        <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
      </Link>

      {/* Account Sign Out */}
      <div className="flex justify-end pt-1">
        <Button variant="outline" loading={loggingOut} onClick={handleLogout}>
          <LogOut className="h-4 w-4" />
          退出登录
        </Button>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<ListPageSkeleton rows={5} />}>
      <SettingsInner />
    </Suspense>
  );
}
