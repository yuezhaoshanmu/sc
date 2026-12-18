import React from "react";
import { cn } from "@/lib/utils";

interface LogoProps {
  size?: "sm" | "md" | "lg";
  showSubtitle?: boolean;
  className?: string;
}

export function LexiLogo({ size = "md", showSubtitle = false, className }: LogoProps) {
  const iconWidth = size === "sm" ? 24 : size === "lg" ? 34 : 28;
  const iconHeight = Math.round((iconWidth * 39) / 35);

  return (
    <div className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      {/* Official Lexi open-book + terracotta bookmark mark (from assets/lexi-book.svg) */}
      <svg
        width={iconWidth}
        height={iconHeight}
        viewBox="0 0 35 39"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          className="fill-[#1D584C] dark:fill-[#58C4A4]"
          d="M1 5Q10 5 16.5 11V36Q10 30 1 30Z M19 11Q26 5 34 5V30Q26 30 19 36Z"
        />
        <path
          className="fill-[#B7643D] dark:fill-[#DF8969]"
          d="M22 3l7-3v18l-3.5-1.3-3.5 4.1Z"
        />
        <path
          d="M5 11q4 .5 8 3.5M5 16q4 .5 8 3.5"
          className="stroke-[#F9F8F3] dark:stroke-[#101715]"
          strokeWidth="1.4"
        />
      </svg>
      <div className="flex flex-col leading-none">
        <div className="flex items-baseline gap-1.5">
          <span
            className={cn(
              "font-serif-zh font-bold tracking-tight text-[var(--text-primary)]",
              size === "lg" ? "text-[26px]" : size === "sm" ? "text-[19px]" : "text-[21px]"
            )}
          >
            拾词
          </span>
          <span
            className={cn(
              "font-en italic font-normal text-[var(--brand)]",
              size === "lg" ? "text-[20px]" : size === "sm" ? "text-[16px]" : "text-[17px]"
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
