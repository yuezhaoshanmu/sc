import React from "react";
import { cn } from "@/lib/utils";

interface LogoProps {
  size?: "sm" | "md" | "lg";
  showSubtitle?: boolean;
  className?: string;
}

export function LexiLogo({ size = "md", showSubtitle = false, className }: LogoProps) {
  const iconSize = size === "sm" ? 28 : size === "lg" ? 44 : 34;

  return (
    <div className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="64" height="64" rx="16" className="fill-[#176B5B] dark:fill-[#1D594B]" />
        <rect x="14" y="16" width="26" height="34" rx="5" fill="#FFFFFF" fillOpacity="0.22" />
        <rect x="20" y="13" width="28" height="36" rx="6" fill="#FFFFFF" />
        <path
          d="M27 22V39H41"
          stroke="#123D30"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M34 31L41 24" stroke="#55C5A5" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="41" cy="24" r="2.2" fill="#176B5B" />
      </svg>
      <div className="flex flex-col leading-none">
        <div className="flex items-baseline gap-1.5">
          <span
            className={cn(
              "font-semibold tracking-tight text-[var(--text-primary)]",
              size === "lg" ? "text-2xl" : size === "sm" ? "text-base" : "text-lg"
            )}
          >
            拾词
          </span>
          <span
            className={cn(
              "font-en font-medium tracking-wide text-[var(--brand)]",
              size === "lg" ? "text-sm" : "text-xs"
            )}
          >
            Lexi
          </span>
        </div>
        {showSubtitle && (
          <span className="mt-1 text-xs text-[var(--text-secondary)]">
            江西专升本英语智能背词平台
          </span>
        )}
      </div>
    </div>
  );
}
