"use client";

import React from "react";
import { Loader2, AlertCircle, Inbox, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "warning";
  size?: "sm" | "md" | "lg" | "icon";
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      loading = false,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const variantClasses: Record<NonNullable<ButtonProps["variant"]>, string> = {
      primary:
        "bg-[var(--brand)] text-white dark:text-[#0B1915] hover:bg-[var(--brand-hover)] active:scale-[0.985] border border-transparent shadow-[0_1px_2px_rgba(16,84,67,0.18)]",
      secondary:
        "bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--border-subtle)] active:scale-[0.985] border border-transparent",
      outline:
        "bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[var(--brand)]/60 hover:text-[var(--brand)] active:scale-[0.985]",
      ghost:
        "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] border border-transparent",
      danger:
        "bg-[var(--wrong-soft)] text-[var(--wrong)] border border-[var(--wrong)]/25 hover:bg-[var(--wrong)] hover:text-white active:scale-[0.985]",
      warning:
        "bg-[var(--unfamiliar-soft)] text-[var(--unfamiliar)] border border-[var(--unfamiliar)]/30 hover:bg-[var(--unfamiliar)] hover:text-white active:scale-[0.985]",
    };

    const sizeClasses: Record<NonNullable<ButtonProps["size"]>, string> = {
      sm: "h-8 px-3 text-xs rounded-lg gap-1.5",
      md: "h-10 px-4 text-sm rounded-xl gap-2",
      lg: "h-11 px-5 text-sm font-medium rounded-xl gap-2",
      icon: "h-9 w-9 rounded-xl p-0 justify-center",
    };

    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cn(
          "inline-flex items-center justify-center font-medium transition-[background-color,border-color,color,transform,opacity] duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none",
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
        {children}
      </button>
    );
  }
);
Button.displayName = "Button";

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-2xl lexi-surface", className)} {...props}>
      {children}
    </div>
  );
}

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "w-full h-11 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-[border-color,box-shadow] duration-150 focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 focus:outline-none disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export function Badge({
  children,
  variant = "default",
  className,
}: {
  children: React.ReactNode;
  variant?: "default" | "brand" | "correct" | "wrong" | "unfamiliar" | "favorite";
  className?: string;
}) {
  const styles = {
    default: "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
    brand: "bg-[var(--brand-soft)] text-[var(--brand)]",
    correct: "bg-[var(--correct-soft)] text-[var(--correct)]",
    wrong: "bg-[var(--wrong-soft)] text-[var(--wrong)]",
    unfamiliar: "bg-[var(--unfamiliar-soft)] text-[var(--unfamiliar)]",
    favorite: "bg-[var(--favorite-soft)] text-[var(--favorite)]",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-medium",
        styles[variant],
        className
      )}
    >
      {children}
    </span>
  );
}

export function ProgressBar({
  value,
  max = 100,
  className,
  barClassName,
}: {
  value: number;
  max?: number;
  className?: string;
  barClassName?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      className={cn(
        "h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]",
        className
      )}
    >
      <div
        className={cn(
          "h-full rounded-full bg-[var(--brand)] transition-[width] duration-200 ease-out",
          barClassName
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-xl bg-[var(--bg-subtle)]/90",
        className
      )}
    />
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-20 w-52 rounded-2xl" />
      </div>
      <div className="rounded-2xl lexi-surface p-6 sm:p-8 flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex items-center gap-6 w-full md:w-auto">
          <Skeleton className="h-24 w-24 rounded-full shrink-0" />
          <div className="space-y-2.5 flex-1">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-56" />
            <Skeleton className="h-3.5 w-48" />
          </div>
        </div>
        <Skeleton className="h-12 w-full md:w-44 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
    </div>
  );
}

export function ListPageSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-10 w-36 rounded-xl" />
      </div>
      <div className="rounded-2xl lexi-surface p-5 space-y-3.5">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 py-2">
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-3.5 w-52" />
            </div>
            <Skeleton className="h-6 w-20 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function StaleBanner({
  message,
  onRetry,
  refreshing,
}: {
  message: string;
  onRetry: () => void;
  refreshing?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[var(--unfamiliar)]/30 bg-[var(--unfamiliar-soft)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="text-[var(--text-primary)]">
        已为您保留最近一次有效数据 · {message}
      </span>
      <button
        type="button"
        onClick={onRetry}
        disabled={refreshing}
        className="inline-flex items-center gap-1 font-medium text-[var(--brand)] hover:underline cursor-pointer disabled:opacity-50"
      >
        <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
        重试同步
      </button>
    </div>
  );
}

export function PageLoading({ text = "正在加载数据..." }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-[var(--text-secondary)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--brand)] mb-2.5" />
      <p className="text-xs">{text}</p>
    </div>
  );
}

export function PageError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="p-8 text-center max-w-md mx-auto my-10">
      <AlertCircle className="h-7 w-7 text-[var(--wrong)] mx-auto mb-3" />
      <p className="text-sm font-medium text-[var(--text-primary)] mb-1">数据加载遇到问题</p>
      <p className="text-xs text-[var(--text-secondary)] mb-4">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          重新加载
        </Button>
      )}
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-6 text-center">
      <div className="h-11 w-11 rounded-2xl bg-[var(--bg-subtle)] flex items-center justify-center mb-3 text-[var(--text-secondary)]">
        <Inbox className="h-5 w-5" />
      </div>
      <p className="text-sm font-medium text-[var(--text-primary)]">{title}</p>
      {description && (
        <p className="text-xs text-[var(--text-secondary)] mt-1 max-w-sm leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
