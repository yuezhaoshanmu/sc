"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const HEARTBEAT_INTERVAL_MS = 30_000;
const IDLE_TIMEOUT_MS = 5 * 60_000; // Pause counting after 5 minutes of no interaction

function getClientSessionId(): string {
  if (typeof window === "undefined") return "ssr";
  const key = "lexi-tab-session-id";
  let id = window.sessionStorage.getItem(key);
  if (!id) {
    id = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(key, id);
  }
  return id;
}

/**
 * Tracks real active study & site time:
 * - Only ticks when document.visibilityState === "visible" and user interacted within 5 min
 * - Records ONLY the fact of interaction (no keystrokes or input values)
 * - Flushes every 30s and on pagehide via sendBeacon
 * - Retries failed delta safely; server-side 30s deduplication prevents multi-tab/multi-device overlap
 */
export function HeartbeatTracker() {
  const pathname = usePathname();
  const lastActivityRef = useRef<number>(Date.now());
  const accumulatedRef = useRef<number>(0);
  const pendingRetryRef = useRef<number>(0);
  const pathnameRef = useRef<string>(pathname);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const clientSessionId = getClientSessionId();

    const markActive = () => {
      lastActivityRef.current = Date.now();
    };

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
      "wheel",
    ];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));

    // 1-second local active ticker (paused when tab hidden or idle > 5 min)
    const tickTimer = window.setInterval(() => {
      const visible = document.visibilityState === "visible";
      const idleMs = Date.now() - lastActivityRef.current;
      if (visible && idleMs < IDLE_TIMEOUT_MS) {
        accumulatedRef.current = Math.min(30, accumulatedRef.current + 1);
      }
    }, 1000);

    const getPracticeContext = () => {
      const match = pathnameRef.current.match(
        /^\/practice\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
      );
      return {
        isPracticing: Boolean(match),
        practiceSessionId: match ? match[1] : null,
      };
    };

    const flush = async (useBeacon = false) => {
      const delta = Math.min(30, accumulatedRef.current + pendingRetryRef.current);
      if (delta <= 0 && document.visibilityState !== "visible") return;
      if (delta <= 0 && Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) return;

      accumulatedRef.current = 0;
      const { isPracticing, practiceSessionId } = getPracticeContext();
      const payload = JSON.stringify({
        clientSessionId,
        deltaSeconds: delta,
        isPracticing,
        practiceSessionId,
      });

      if (useBeacon && typeof navigator !== "undefined" && navigator.sendBeacon) {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon("/api/user/heartbeat", blob);
        pendingRetryRef.current = 0;
        return;
      }

      try {
        const res = await fetch("/api/user/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        });
        if (res.ok) {
          pendingRetryRef.current = 0;
        } else {
          pendingRetryRef.current = Math.min(30, delta);
        }
      } catch {
        pendingRetryRef.current = Math.min(30, delta);
      }
    };

    // Initial ping on mount so online status reflects promptly
    flush(false);

    const hbTimer = window.setInterval(() => {
      flush(false);
    }, HEARTBEAT_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        flush(true);
      } else {
        lastActivityRef.current = Date.now();
      }
    };

    const handlePageHide = () => {
      flush(true);
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handlePageHide);

    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(hbTimer);
      events.forEach((ev) => window.removeEventListener(ev, markActive));
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handlePageHide);
    };
  }, []);

  return null;
}
