import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Shield, Users, BarChart2 } from "lucide-react";
import { getCurrentUserContext } from "@/lib/supabase/auth-helpers";

export const dynamic = "force-dynamic";

/**
 * Server-side admin route guard (in addition to middleware, API requireAdminUser, and PostgreSQL RLS).
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getCurrentUserContext();
  if (!ctx || ctx.role !== "admin") {
    redirect("/dashboard");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">拾词 · 管理员后台</p>
            <p className="text-xs text-[var(--text-secondary)]">
              当前管理员：{ctx.profile.username}（权限经服务端与数据库 RLS 双重校验）
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--brand)] text-[var(--text-primary)]"
          >
            <BarChart2 className="h-3.5 w-3.5 text-[var(--brand)]" />
            平台数据概览
          </Link>
          <Link
            href="/admin/users"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--bg-card)] border border-[var(--border-subtle)] hover:border-[var(--brand)] text-[var(--text-primary)]"
          >
            <Users className="h-3.5 w-3.5 text-[var(--brand)]" />
            用户与活跃管理
          </Link>
        </div>
      </div>

      {children}
    </div>
  );
}
