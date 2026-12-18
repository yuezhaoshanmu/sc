"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  CloudOff,
  CornerDownLeft,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { Button, Badge, ProgressBar, PageError, Skeleton } from "@/components/ui/primitives";
import {
  PronunciationButton,
  playFeedbackTone,
  preloadWordsAudio,
  stopActivePronunciation,
  useWordSpeech,
} from "@/components/audio-player";
import {
  consumePreloadedSession,
  getClientCacheUser,
  invalidateCacheKeys,
} from "@/lib/client/cache";
import {
  PracticeSyncController,
  type QueuedAnswerEvent,
  type SyncStatus,
} from "@/lib/client/practice-sync";
import {
  gradeChineseAnswer,
  gradeEnglishAnswer,
  type GradeResult,
} from "@/lib/grading/evaluator";
import { formatShortDuration } from "@/lib/time";
import type { AnswerResult, PracticeItemRecord, PracticeSessionRecord, WordRecord } from "@/lib/types";
import { cn } from "@/lib/utils";

interface EnrichedItem extends PracticeItemRecord {
  word: WordRecord;
  synonyms?: string[];
  is_favorite?: boolean;
}

interface SessionPayload {
  session: PracticeSessionRecord;
  items: EnrichedItem[];
}

/**
 * Detects whether a misspelling is a pure adjacent-letter transposition (e.g. "contorl" vs "control")
 * so we show "再看一下字母顺序" ONLY when it is genuinely a letter-order swap.
 */
function detectAdjacentTransposition(
  rawUser: string,
  rawTarget: string
): { start: number; end: number } | null {
  const u = rawUser.trim().toLowerCase();
  const t = rawTarget.trim().toLowerCase();
  if (!u || u.length !== t.length || u === t) return null;
  const diffs: number[] = [];
  for (let i = 0; i < u.length; i++) {
    if (u[i] !== t[i]) diffs.push(i);
  }
  if (
    diffs.length === 2 &&
    diffs[1] === diffs[0] + 1 &&
    u[diffs[0]] === t[diffs[1]] &&
    u[diffs[1]] === t[diffs[0]]
  ) {
    return { start: diffs[0], end: diffs[1] + 1 };
  }
  return null;
}

const QUESTION_TYPE_LABEL: Record<string, string> = {
  zh2en: "中译英拼写",
  en2zh: "英译中释义",
  listen: "听音拼写",
  flashcard: "记忆卡片",
};

export default function PracticeRoomPage() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const sessionId = params.sessionId;
  const { speak } = useWordSpeech();

  const [session, setSession] = useState<PracticeSessionRecord | null>(null);
  const [items, setItems] = useState<EnrichedItem[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Per-question instant local state
  const [inputVal, setInputVal] = useState("");
  const [revealedHints, setRevealedHints] = useState<string[]>([]);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [feedback, setFeedback] = useState<{
    result: Exclude<AnswerResult, "pending">;
    grade: GradeResult | null;
    userAnswer: string;
    reviewRequested?: boolean;
  } | null>(null);

  // Reinforce retry input after wrong answer (NEVER overwrites first attempt!)
  const [retryInput, setRetryInput] = useState("");
  const [retryStatus, setRetryStatus] = useState<string | null>(null);

  // Focus & local preferences
  const [paused, setPaused] = useState(false);
  const [showQuickSettings, setShowQuickSettings] = useState(false);
  const [autoPlayAudio, setAutoPlayAudio] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoNextOnCorrect, setAutoNextOnCorrect] = useState(false);
  const [autoNextDelayMs, setAutoNextDelayMs] = useState(750);
  const [showHomophonic, setShowHomophonic] = useState(true);

  // Cloud sync status (offline-resilient batched background queue)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    pendingCount: 0,
    syncing: false,
    lastError: null,
  });
  const [finishing, setFinishing] = useState(false);
  const [finishSyncError, setFinishSyncError] = useState<string | null>(null);

  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const questionStartRef = useRef<number>(Date.now());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef<boolean>(false);
  const autoNextTimerRef = useRef<number | null>(null);
  const syncControllerRef = useRef<PracticeSyncController | null>(null);
  const answeredIdsRef = useRef<Set<string>>(new Set());

  // Editorial progressive-disclosure UI states
  const [showHintPanel, setShowHintPanel] = useState(false);
  const [showFeedbackHomophonic, setShowFeedbackHomophonic] = useState(false);
  const [showReinforceBox, setShowReinforceBox] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);

  // Initialize session: 0ms from preloaded handoff, or fast single GET on reload/resume
  const loadSession = useCallback(async () => {
    setError(null);
    let payload = consumePreloadedSession<SessionPayload>(sessionId);

    if (!payload) {
      setLoading(true);
      try {
        const res = await fetch(`/api/practice/sessions/${sessionId}?includeStats=0`, {
          credentials: "same-origin",
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "无法加载练习会话");
          setLoading(false);
          return;
        }
        payload = { session: data.session, items: data.items };
      } catch {
        setError("网络连接失败，请重试");
        setLoading(false);
        return;
      }
    }

    const userId = payload.session.user_id || getClientCacheUser() || "anon";

    // Initialize IndexedDB-backed batch sync controller and hydrate any unsynced answers from refresh/offline
    syncControllerRef.current?.destroy();
    const controller = new PracticeSyncController({
      userId,
      sessionId,
      onStatus: setSyncStatus,
    });
    syncControllerRef.current = controller;

    const pendingEvents = await controller.hydrateFromDisk();
    const pendingByItemId = new Map<string, QueuedAnswerEvent>();
    for (const ev of pendingEvents) {
      if (ev.action !== "retry_reinforce") {
        pendingByItemId.set(ev.itemId, ev);
      }
    }

    // Merge server state + any locally queued (not-yet-synced) answers seamlessly
    let completedDelta = 0;
    let correctDelta = 0;
    let wrongDelta = 0;
    let unfamiliarDelta = 0;
    let hintedDelta = 0;

    const mergedItems = payload.items.map((it) => {
      if (it.result !== "pending") {
        answeredIdsRef.current.add(it.id);
        return it;
      }
      const pending = pendingByItemId.get(it.id);
      if (!pending) return it;

      answeredIdsRef.current.add(it.id);
      completedDelta++;
      if (pending.optimisticResult === "correct") correctDelta++;
      else if (pending.optimisticResult === "wrong") wrongDelta++;
      else if (pending.optimisticResult === "unfamiliar") unfamiliarDelta++;
      else if (pending.optimisticResult === "hinted_correct") hintedDelta++;

      return {
        ...it,
        result: pending.optimisticResult,
        user_answer: pending.userAnswer,
        used_hint: pending.usedHint,
        is_unfamiliar: pending.optimisticResult === "unfamiliar",
      };
    });

    const nextCompleted = payload.session.completed_count + completedDelta;
    const nextCorrect = payload.session.correct_count + correctDelta;
    const mergedSession: PracticeSessionRecord = {
      ...payload.session,
      completed_count: nextCompleted,
      correct_count: nextCorrect,
      wrong_count: payload.session.wrong_count + wrongDelta,
      unfamiliar_count: payload.session.unfamiliar_count + unfamiliarDelta,
      hinted_count: payload.session.hinted_count + hintedDelta,
      accuracy:
        nextCompleted > 0 ? Math.round((nextCorrect / nextCompleted) * 10000) / 100 : 0,
    };

    setSession(mergedSession);
    setItems(mergedItems);
    setElapsedSeconds(mergedSession.active_duration_seconds || 0);
    setAutoPlayAudio(mergedSession.settings?.autoPlayAudio !== false);
    setAutoNextOnCorrect(Boolean(mergedSession.settings?.autoNextOnCorrect));
    setShowHomophonic(mergedSession.settings?.showHomophonic !== false);

    // Load local sound preference
    try {
      const savedSound = window.localStorage.getItem("lexi-sound-enabled");
      if (savedSound === "0") setSoundEnabled(false);
      const savedDelay = Number(window.localStorage.getItem("lexi-autonext-ms"));
      if (savedDelay >= 400 && savedDelay <= 2500) setAutoNextDelayMs(savedDelay);
    } catch {
      // ignore
    }

    const firstPending = mergedItems.findIndex((it) => it.result === "pending");
    if (firstPending === -1 && mergedItems.length > 0) {
      // Wait for pending sync before entering summary
      await controller.flushNow();
      router.replace(`/practice/${sessionId}/summary`);
      return;
    }

    setCurrentIdx(firstPending >= 0 ? firstPending : 0);
    questionStartRef.current = Date.now();
    setLoading(false);
  }, [sessionId, router]);

  useEffect(() => {
    void loadSession();
    return () => {
      if (autoNextTimerRef.current) window.clearTimeout(autoNextTimerRef.current);
      stopActivePronunciation();
      syncControllerRef.current?.destroy();
    };
  }, [loadSession]);

  const currentItem = items[currentIdx] ?? null;
  const word = currentItem?.word ?? null;
  const settings = session?.settings;

  // Preload the next 3 words' audio in the background so playback never stalls!
  useEffect(() => {
    if (items.length === 0) return;
    const upcomingWords = items
      .slice(currentIdx, currentIdx + 4)
      .map((it) => it.word?.word)
      .filter((w): w is string => Boolean(w));
    preloadWordsAudio(upcomingWords, "en-US");
  }, [items, currentIdx]);

  // Active timer tick (pauses when paused or tab hidden)
  useEffect(() => {
    if (!session || paused) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setElapsedSeconds((s) => s + 1);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session, paused]);

  // Reset per-question UI immediately on question switch (<16ms!)
  useEffect(() => {
    if (!currentItem || !word || paused) return;
    if (autoNextTimerRef.current) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    stopActivePronunciation();

    setInputVal("");
    setRevealedHints([]);
    setShowHintPanel(false);
    setShowFeedbackHomophonic(false);
    setShowReinforceBox(false);
    setCardFlipped(false);
    setFeedback(null);
    setRetryInput("");
    setRetryStatus(null);
    questionStartRef.current = Date.now();

    if (currentItem.question_type !== "flashcard") {
      requestAnimationFrame(() => inputRef.current?.focus());
    }

    const shouldAutoSpeak =
      currentItem.question_type === "listen" ||
      (autoPlayAudio && currentItem.question_type !== "zh2en");

    if (shouldAutoSpeak) {
      void speak(word.word, { accent: "en-US", rate: 0.9 });
    }
  }, [currentItem?.id, paused, autoPlayAudio, speak, word]);

  const finishAndGoSummary = useCallback(async () => {
    setFinishing(true);
    setFinishSyncError(null);
    try {
      // Strictly verify 100% cloud sync before showing summary — never falsely claim saved!
      const synced = syncControllerRef.current
        ? await syncControllerRef.current.flushNow()
        : true;
      if (!synced) {
        setFinishSyncError("尚有答题记录未同步至云端，请确认网络恢复后点击重试。");
        setFinishing(false);
        return;
      }

      const res = await fetch(`/api/practice/sessions/${sessionId}/finish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      if (!res.ok) {
        setFinishSyncError("保存完成状态失败，请点击重试。");
        setFinishing(false);
        return;
      }

      if (soundEnabled) playFeedbackTone("complete");
      invalidateCacheKeys([
        "dashboard",
        "review",
        "wrong-words",
        "unfamiliar",
        "profile",
        "history",
        "analytics",
        "word-state-lite",
      ]);
      router.push(`/practice/${sessionId}/summary`);
    } catch {
      setFinishSyncError("网络连接异常，请点击重试完成云端同步。");
      setFinishing(false);
    }
  }, [sessionId, router, soundEnabled]);

  const goNext = useCallback(() => {
    if (autoNextTimerRef.current) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    stopActivePronunciation();

    const nextPending = items.findIndex((it, idx) => idx > currentIdx && it.result === "pending");
    if (nextPending !== -1) {
      setCurrentIdx(nextPending);
      return;
    }
    const anyPending = items.findIndex((it) => it.result === "pending");
    if (anyPending !== -1) {
      setCurrentIdx(anyPending);
      return;
    }
    void finishAndGoSummary();
  }, [items, currentIdx, finishAndGoSummary]);

  const handleRevealHint = useCallback(
    (hintType: string) => {
      setRevealedHints((prev) => (prev.includes(hintType) ? prev : [...prev, hintType]));
      if (hintType === "audio" && word) {
        void speak(word.word);
      }
    },
    [word, speak]
  );

  const handleNextProgressiveHint = useCallback(() => {
    const order = ["first_letter", "length", "phonetic", "homophonic", "audio"];
    const next = order.find((h) => !revealedHints.includes(h));
    if (next) handleRevealHint(next);
  }, [revealedHints, handleRevealHint]);

  /**
   * INSTANT (<15ms!) LOCAL GRADING + OPTIMISTIC UPDATE + BACKGROUND BATCH SYNC
   * Zero waiting for Tokyo network RTT!
   */
  const handleSubmit = useCallback(
    (
      action: "submit" | "unfamiliar" | "flashcard",
      flashcardRating?: "mastered" | "vague" | "unfamiliar" | "unknown"
    ) => {
      if (!currentItem || !word || !session || feedback) return;
      if (answeredIdsRef.current.has(currentItem.id)) return;
      if (action === "submit" && !inputVal.trim()) return;

      const responseTimeMs = Math.max(0, Date.now() - questionStartRef.current);
      const usedHint = revealedHints.length > 0;
      const submittedAnswer = action === "submit" ? inputVal : "";

      let result: Exclude<AnswerResult, "pending">;
      let grade: GradeResult | null = null;

      if (action === "unfamiliar") {
        result = "unfamiliar";
      } else if (action === "flashcard") {
        if (flashcardRating === "mastered") {
          result = usedHint ? "hinted_correct" : "correct";
        } else if (flashcardRating === "vague") {
          result = "hinted_correct";
        } else if (flashcardRating === "unfamiliar") {
          result = "unfamiliar";
        } else {
          result = "wrong";
        }
      } else {
        grade =
          currentItem.question_type === "en2zh"
            ? gradeChineseAnswer(submittedAnswer, word)
            : gradeEnglishAnswer(submittedAnswer, word, currentItem.synonyms);

        result = grade.isCorrect ? (usedHint ? "hinted_correct" : "correct") : "wrong";
      }

      // Mark answered synchronously to prevent any double-click duplicate!
      answeredIdsRef.current.add(currentItem.id);

      const isIndependentCorrect = result === "correct" && !usedHint;
      const eventId = `ev_${currentItem.id}`;
      const answeredAt = new Date().toISOString();

      // 1. Update local session counters instantaneously
      setSession((prev) => {
        if (!prev) return prev;
        const completed = prev.completed_count + 1;
        const correct = prev.correct_count + (isIndependentCorrect ? 1 : 0);
        const wrong = prev.wrong_count + (result === "wrong" ? 1 : 0);
        const unfamiliar = prev.unfamiliar_count + (result === "unfamiliar" ? 1 : 0);
        const hinted = prev.hinted_count + (result === "hinted_correct" ? 1 : 0);
        const streak = isIndependentCorrect ? prev.current_streak + 1 : 0;
        const maxStreak = Math.max(prev.max_streak, streak);
        const accuracy = Math.round((correct / completed) * 10000) / 100;
        return {
          ...prev,
          completed_count: completed,
          correct_count: correct,
          wrong_count: wrong,
          unfamiliar_count: unfamiliar,
          hinted_count: hinted,
          current_streak: streak,
          max_streak: maxStreak,
          accuracy,
        };
      });

      // 2. Update local item list instantaneously
      setItems((prev) =>
        prev.map((it) =>
          it.id === currentItem.id
            ? {
                ...it,
                result,
                user_answer: submittedAnswer,
                used_hint: usedHint,
                is_unfamiliar: result === "unfamiliar",
              }
            : it
        )
      );

      // 3. Enqueue into IndexedDB-backed batch sync queue (ZERO UI blocking!)
      syncControllerRef.current?.enqueue({
        eventId,
        userId: session.user_id,
        sessionId,
        itemId: currentItem.id,
        action,
        userAnswer: submittedAnswer,
        usedHint,
        hintTypes: revealedHints,
        flashcardRating,
        responseTimeMs,
        answeredAt,
        optimisticResult: result,
      });

      if (isIndependentCorrect && soundEnabled) {
        playFeedbackTone("correct");
      }

      if (action === "flashcard") {
        // Compute next index directly against updated items (zero stale closure!)
        const nextIdx = items.findIndex(
          (it, idx) => idx > currentIdx && it.id !== currentItem.id && it.result === "pending"
        );
        if (nextIdx !== -1) {
          setCurrentIdx(nextIdx);
        } else {
          const anyOther = items.findIndex(
            (it) => it.id !== currentItem.id && it.result === "pending"
          );
          if (anyOther !== -1) {
            setCurrentIdx(anyOther);
          } else {
            void finishAndGoSummary();
          }
        }
        return;
      }

      // 4. Show immediate visual feedback (<15ms!)
      setFeedback({
        result,
        grade,
        userAnswer: submittedAnswer,
      });

      // Play pronunciation asynchronously on reveal (never blocks UI!)
      if (autoPlayAudio && (currentItem.question_type === "zh2en" || action === "unfamiliar")) {
        void speak(word.word, { accent: "en-US", rate: 0.9 });
      }

      if ((result === "correct" || result === "hinted_correct") && autoNextOnCorrect) {
        autoNextTimerRef.current = window.setTimeout(() => {
          goNext();
        }, autoNextDelayMs);
      }
    },
    [
      currentItem,
      word,
      session,
      feedback,
      inputVal,
      revealedHints,
      sessionId,
      soundEnabled,
      items,
      currentIdx,
      autoPlayAudio,
      autoNextOnCorrect,
      autoNextDelayMs,
      speak,
      goNext,
      finishAndGoSummary,
    ]
  );

  // Instant local reinforce retry check + async log
  const handleRetryReinforce = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentItem || !word || !session || !retryInput.trim()) return;
    const grade =
      currentItem.question_type === "en2zh"
        ? gradeChineseAnswer(retryInput, word)
        : gradeEnglishAnswer(retryInput, word);

    if (grade.isCorrect) {
      setRetryStatus("巩固拼写正确！首次错误记录仍保留用于错词复习。");
      const val = retryInput;
      setRetryInput("");
      syncControllerRef.current?.enqueue({
        eventId: `retry_${currentItem.id}_${Date.now()}`,
        userId: session.user_id,
        sessionId,
        itemId: currentItem.id,
        action: "retry_reinforce",
        userAnswer: val,
        usedHint: false,
        hintTypes: [],
        responseTimeMs: 0,
        answeredAt: new Date().toISOString(),
        optimisticResult: "wrong",
      });
    } else {
      setRetryStatus("仍有出入，请对照正确答案再输入一遍。");
    }
  };

  const handleRequestReview = async () => {
    if (!currentItem) return;
    setFeedback((prev) => (prev ? { ...prev, reviewRequested: true } : prev));
    void fetch(`/api/practice/sessions/${sessionId}/review-override`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: currentItem.id }),
    }).catch(() => {});
  };

  // Optimistic instant favorite toggle
  const handleToggleFavorite = useCallback(() => {
    if (!currentItem || !word) return;
    const nextFav = !currentItem.is_favorite;
    setItems((prev) =>
      prev.map((it) => (it.id === currentItem.id ? { ...it, is_favorite: nextFav } : it))
    );
    invalidateCacheKeys(["favorites", "word-state-lite"]);
    void fetch("/api/user/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wordId: word.id, favorite: nextFav }),
    }).catch(() => {});
  }, [currentItem, word]);

  const handleSaveAndExit = async () => {
    if (syncControllerRef.current) {
      await syncControllerRef.current.flushNow();
    }
    void fetch(`/api/practice/sessions/${sessionId}/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({ status: "paused" }),
    });
    invalidateCacheKeys(["dashboard", "history", "word-state-lite"]);
    router.push("/dashboard");
  };

  // Stable ref-backed global keyboard listener (binds ONCE, never re-binds per keystroke!)
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (e.isComposing || e.keyCode === 229 || isComposingRef.current) return;

    if (e.key === "Escape") {
      e.preventDefault();
      setPaused((p) => !p);
      return;
    }
    if (paused || finishing) return;

    if (e.altKey && e.key.toLowerCase() === "p" && word) {
      e.preventDefault();
      void speak(word.word);
    } else if (e.altKey && e.key.toLowerCase() === "h" && !feedback) {
      e.preventDefault();
      handleNextProgressiveHint();
    } else if (e.altKey && e.key.toLowerCase() === "u" && !feedback) {
      e.preventDefault();
      handleSubmit("unfamiliar");
    } else if (e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      handleToggleFavorite();
    } else if (e.key === "Enter" && feedback) {
      const activeTag = document.activeElement?.getAttribute("data-retry-input");
      if (!activeTag) {
        e.preventDefault();
        goNext();
      }
    } else if (
      e.code === "Space" &&
      currentItem?.question_type === "flashcard" &&
      !cardFlipped &&
      document.activeElement?.tagName !== "INPUT"
    ) {
      e.preventDefault();
      setCardFlipped(true);
    }
  };

  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const wordDisplaySize = useMemo(() => {
    const len = word?.word.length || 0;
    if (len >= 14) return "text-3xl sm:text-5xl";
    if (len >= 10) return "text-4xl sm:text-5xl";
    return "text-4xl sm:text-6xl";
  }, [word?.word.length]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--bg-page)]">
        <div className="h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 flex items-center justify-between max-w-3xl mx-auto w-full">
          <Skeleton className="h-6 w-16" />
          <Skeleton className="h-2 w-48 rounded-full" />
          <Skeleton className="h-6 w-16" />
        </div>
        <div className="flex-1 flex items-center justify-center px-4">
          <Skeleton className="w-full max-w-xl h-80 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error && !session) return <PageError message={error} onRetry={loadSession} />;
  if (!session || !currentItem || !word) return null;

  const qType = currentItem.question_type;
  const displayQuestionNum = Math.min(
    session.completed_count + (feedback ? 0 : 1),
    session.planned_count
  );

  // Adaptive serif prompt size for short vs long Chinese meanings
  const zhPromptSize =
    word.meanings.length <= 6
      ? "text-[42px] sm:text-[60px]"
      : word.meanings.length <= 14
      ? "text-[32px] sm:text-[46px]"
      : "text-[24px] sm:text-[34px]";

  const transposition =
    feedback?.result === "wrong" && (qType === "zh2en" || qType === "listen")
      ? detectAdjacentTransposition(feedback.userAnswer || "", word.word)
      : null;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--bg-page)]">
      {/* Top Focus Header (Screen 03 & 04) */}
      <header className="sticky top-0 z-20 bg-[var(--bg-page)]/95 backdrop-blur-sm border-b border-[var(--border-subtle)]">
        <div className="max-w-[1136px] mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={handleSaveAndExit}
            className="inline-flex items-center gap-1.5 text-[14px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0 min-h-[44px]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">退出练习</span>
          </button>

          {/* Center Progress Line + Counter */}
          <div className="flex-1 max-w-md flex items-center gap-3.5">
            <div className="flex-1 h-1.5 rounded-full bg-[var(--border-subtle)]/70 overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-200"
                style={{
                  width: `${
                    session.planned_count > 0
                      ? Math.min(100, (session.completed_count / session.planned_count) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <span className="text-[14px] font-medium text-[var(--text-primary)] tabular-nums shrink-0">
              {displayQuestionNum}
              <span className="text-[var(--text-tertiary)] font-normal">
                {" "}
                / {session.planned_count}
              </span>
            </span>
          </div>

          {/* Right: Quiet Timer + Settings + Pause */}
          <div className="flex items-center gap-2 shrink-0">
            {settings?.enableTimer !== false && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[13.5px] text-[var(--text-tertiary)] tabular-nums mr-1">
                {formatShortDuration(elapsedSeconds)}
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowQuickSettings((v) => !v)}
              aria-label="练习快捷设置"
              className={cn(
                "h-9 w-9 rounded-lg flex items-center justify-center transition-colors cursor-pointer",
                showQuickSettings
                  ? "bg-[var(--brand-soft)] text-[var(--brand)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? "继续练习" : "暂停练习"}
              className="h-9 w-9 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
            >
              {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Inline Quick Settings Drawer */}
        {showQuickSettings && (
          <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-3 lexi-enter">
            <div className="max-w-[640px] mx-auto flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoPlayAudio}
                    onChange={(e) => setAutoPlayAudio(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  <span>自动发音</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => {
                      setSoundEnabled(e.target.checked);
                      try {
                        window.localStorage.setItem("lexi-sound-enabled", e.target.checked ? "1" : "0");
                      } catch {}
                    }}
                    className="accent-[var(--brand)]"
                  />
                  <span className="inline-flex items-center gap-1">
                    {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                    反馈音效
                  </span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoNextOnCorrect}
                    onChange={(e) => setAutoNextOnCorrect(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  <span>答对自动下一题</span>
                </label>
              </div>
              {autoNextOnCorrect && (
                <div className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <span>延时</span>
                  {[500, 750, 1200].map((ms) => (
                    <button
                      key={ms}
                      type="button"
                      onClick={() => {
                        setAutoNextDelayMs(ms);
                        try {
                          window.localStorage.setItem("lexi-autonext-ms", String(ms));
                        } catch {}
                      }}
                      className={cn(
                        "px-2 py-0.5 rounded-md cursor-pointer",
                        autoNextDelayMs === ms
                          ? "bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                          : "hover:bg-[var(--bg-subtle)]"
                      )}
                    >
                      {(ms / 1000).toFixed(1)}s
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Cardless Editorial Practice Canvas (560-640px centered) */}
      <main className="flex-1 flex flex-col items-center justify-center px-5 py-6 sm:py-10">
        {finishSyncError ? (
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-7 text-center space-y-4 lexi-enter">
            <CloudOff className="h-8 w-8 text-[var(--unfamiliar)] mx-auto" />
            <h2 className="font-serif-zh text-lg font-bold text-[var(--text-primary)]">
              本轮答题已完成，等待云端同步
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              {finishSyncError}（待同步 {syncStatus.pendingCount} 题，已安全保存在本地，不会丢失）
            </p>
            <Button size="lg" loading={finishing} onClick={finishAndGoSummary} className="w-full">
              <RefreshCw className="h-4 w-4" />
              立即重试同步并生成报告
            </Button>
          </div>
        ) : paused ? (
          <div className="w-full max-w-md rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-8 text-center space-y-5 lexi-enter">
            <h2 className="font-serif-zh text-2xl font-bold text-[var(--text-primary)]">练习已暂停</h2>
            <p className="text-[14px] text-[var(--text-secondary)]">
              已完成 {session.completed_count} / {session.planned_count} 题 · 正确{" "}
              <span className="text-[var(--correct)] font-medium">{session.correct_count}</span> · 错误{" "}
              <span className="text-[var(--wrong)] font-medium">{session.wrong_count}</span> · 不熟{" "}
              <span className="text-[var(--unfamiliar)] font-medium">{session.unfamiliar_count}</span>
            </p>
            <div className="flex justify-center gap-3 pt-1">
              <Button size="lg" onClick={() => setPaused(false)}>
                <Play className="h-4 w-4" />
                继续练习
              </Button>
              <Button variant="outline" size="lg" onClick={handleSaveAndExit}>
                保存并返回
              </Button>
            </div>
          </div>
        ) : (
          <div key={currentItem.id} className="w-full max-w-[600px] flex flex-col items-center lexi-enter">
            {/* Quiet Top Meta Line: Mode | Group | Frequency   ☆ */}
            <div className="w-full flex items-center justify-between text-[13px] text-[var(--text-tertiary)] mb-10 sm:mb-12">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span>{QUESTION_TYPE_LABEL[qType] || "单词练习"}</span>
                <span aria-hidden="true" className="text-[var(--border-strong)]">|</span>
                <span>{word.original_group}</span>
                {settings?.showFrequency !== false && (
                  <>
                    <span aria-hidden="true" className="text-[var(--border-strong)]">|</span>
                    <span>真题 {word.total_frequency} 次</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={handleToggleFavorite}
                title="收藏单词 (Alt+S)"
                aria-label="收藏单词"
                className={cn(
                  "h-9 w-9 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer",
                  currentItem.is_favorite
                    ? "text-[var(--favorite)]"
                    : "text-[var(--text-tertiary)] hover:text-[var(--favorite)]"
                )}
              >
                <Star className={cn("h-[18px] w-[18px]", currentItem.is_favorite && "fill-current")} />
              </button>
            </div>

            {/* Prompt Stage */}
            <div className="w-full text-center space-y-3 mb-8 sm:mb-10">
              {qType === "zh2en" && (
                <>
                  <h2
                    className={cn(
                      "font-serif-zh font-bold text-[var(--text-primary)] leading-snug tracking-tight break-words",
                      zhPromptSize
                    )}
                  >
                    {word.meanings}
                  </h2>
                  {word.part_of_speech && (
                    <p className="text-[13px] text-[var(--text-tertiary)]">{word.part_of_speech}</p>
                  )}
                </>
              )}

              {(qType === "en2zh" || qType === "flashcard") && (
                <>
                  <h2
                    className={cn(
                      "font-en font-normal text-[var(--text-primary)] leading-tight break-words",
                      wordDisplaySize
                    )}
                  >
                    {word.word}
                  </h2>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    {settings?.showPhonetic !== false && (
                      <span className="font-ipa text-[15px] text-[var(--text-secondary)]">
                        /{word.phonetic}/
                      </span>
                    )}
                    <PronunciationButton word={word.word} size="sm" label="听发音" showControls />
                  </div>
                </>
              )}

              {qType === "listen" && (
                <div className="space-y-4 py-2">
                  <p className="text-[14px] text-[var(--text-secondary)]">听发音，拼写英文单词</p>
                  <div className="flex justify-center">
                    <PronunciationButton
                      word={word.word}
                      size="lg"
                      label="播放 / 重听读音"
                      showControls
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Flashcard Mode */}
            {qType === "flashcard" && !feedback && (
              <div className="w-full space-y-6">
                {!cardFlipped ? (
                  <div className="flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      onClick={() => setCardFlipped(true)}
                      className="px-10 h-12"
                    >
                      点击翻面查看释义（Space）
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-6 lexi-enter text-center">
                    <div className="py-4 border-y border-[var(--border-subtle)] space-y-2">
                      <p className="font-serif-zh text-[26px] font-bold text-[var(--text-primary)]">
                        {word.meanings}
                      </p>
                      {showHomophonic && (
                        <p className="text-[13px] text-[var(--text-secondary)]">
                          谐音：{word.chinese_pronunciation}
                        </p>
                      )}
                      {word.phrases?.length > 0 && (
                        <p className="text-[13px] text-[var(--brand)] pt-1">
                          搭配：{word.phrases.join(" · ")}
                        </p>
                      )}
                      {word.example_sentence && (
                        <p className="font-en text-[13.5px] text-[var(--text-secondary)] italic pt-1">
                          {word.example_sentence}
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <Button variant="primary" onClick={() => handleSubmit("flashcard", "mastered")}>
                        已掌握
                      </Button>
                      <Button variant="outline" onClick={() => handleSubmit("flashcard", "vague")}>
                        有点模糊
                      </Button>
                      <Button variant="warning" onClick={() => handleSubmit("flashcard", "unfamiliar")}>
                        不熟
                      </Button>
                      <Button variant="danger" onClick={() => handleSubmit("flashcard", "unknown")}>
                        完全不会
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Typing Input Stage (Screen 03 & 08: Handwriting Underline Input!) */}
            {qType !== "flashcard" && !feedback && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSubmit("submit");
                }}
                className="w-full space-y-6"
              >
                <div className="w-full max-w-[460px] mx-auto">
                  <input
                    ref={inputRef}
                    autoFocus
                    value={inputVal}
                    onChange={(e) => setInputVal(e.target.value)}
                    onCompositionStart={() => {
                      isComposingRef.current = true;
                    }}
                    onCompositionEnd={() => {
                      isComposingRef.current = false;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.nativeEvent.isComposing || isComposingRef.current)) {
                        e.preventDefault();
                      }
                    }}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder={qType === "en2zh" ? "写下中文释义" : "输入英文单词"}
                    className={cn(
                      "w-full bg-transparent border-0 border-b-2 border-[var(--brand)] pb-2.5 pt-1 text-center text-[var(--text-primary)] placeholder:text-[18px] placeholder:font-sans placeholder:text-[var(--text-tertiary)]/70 focus:outline-none transition-colors",
                      qType === "en2zh"
                        ? "text-[26px] sm:text-[32px] font-medium"
                        : "font-en text-[34px] sm:text-[42px] font-normal tracking-wide"
                    )}
                  />

                  {/* Quiet Inline Aux Row: 听发音 | 提示 ⌄ (Screen 03) */}
                  {(qType === "zh2en" || qType === "listen") && (
                    <div className="mt-4 flex flex-col items-center gap-3">
                      <div className="inline-flex items-center gap-4 text-[13.5px] text-[var(--text-secondary)]">
                        <button
                          type="button"
                          onClick={() => handleRevealHint("audio")}
                          className="inline-flex items-center gap-1.5 hover:text-[var(--brand)] transition-colors cursor-pointer py-1"
                        >
                          <Volume2 className="h-4 w-4" />
                          <span>听发音</span>
                        </button>
                        <span aria-hidden="true" className="text-[var(--border-subtle)]">|</span>
                        <button
                          type="button"
                          onClick={() => setShowHintPanel((v) => !v)}
                          className="inline-flex items-center gap-1 hover:text-[var(--brand)] transition-colors cursor-pointer py-1"
                        >
                          <Lightbulb className="h-4 w-4" />
                          <span>提示</span>
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 transition-transform",
                              showHintPanel && "rotate-180"
                            )}
                          />
                        </button>
                      </div>

                      {/* Expandable Hint Options */}
                      {showHintPanel && (
                        <div className="flex flex-wrap items-center justify-center gap-2 lexi-enter">
                          {[
                            { id: "first_letter", label: "首字母" },
                            { id: "length", label: "词长" },
                            { id: "phonetic", label: "音标" },
                            { id: "homophonic", label: "谐音" },
                          ].map((h) => (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => handleRevealHint(h.id)}
                              className={cn(
                                "px-3 py-1 rounded-lg text-[12.5px] border transition-colors cursor-pointer",
                                revealedHints.includes(h.id)
                                  ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)] font-medium"
                                  : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              )}
                            >
                              {h.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Revealed Hint Values */}
                      {revealedHints.some((h) => h !== "audio") && (
                        <div className="flex flex-wrap items-center justify-center gap-3 text-[13px] text-[var(--text-secondary)] lexi-enter">
                          {revealedHints.includes("first_letter") && (
                            <span>
                              首字母：
                              <strong className="font-en text-[var(--brand)]">
                                {word.word.slice(0, 1)}
                              </strong>
                            </span>
                          )}
                          {revealedHints.includes("length") && (
                            <span>
                              词长：<strong>{word.word.length} 字母</strong>
                            </span>
                          )}
                          {revealedHints.includes("phonetic") && (
                            <span className="font-ipa text-[var(--brand)]">/{word.phonetic}/</span>
                          )}
                          {revealedHints.includes("homophonic") && (
                            <span>谐音：{word.chinese_pronunciation}</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Stable Primary Action Row: [ 不熟 ]  [ 提交答案 ↵ ] (Screen 03) */}
                <div className="w-full max-w-[460px] mx-auto pt-4 grid grid-cols-12 gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={() => handleSubmit("unfamiliar")}
                    className="col-span-4 h-12 text-[14.5px] bg-[var(--bg-card)]"
                  >
                    <HelpCircle className="h-4 w-4 text-[var(--text-secondary)]" />
                    不熟
                  </Button>

                  <Button
                    type="submit"
                    size="lg"
                    disabled={!inputVal.trim()}
                    className="col-span-8 h-12 text-[15px]"
                  >
                    提交答案
                    <CornerDownLeft className="h-4 w-4 opacity-80" />
                  </Button>
                </div>
              </form>
            )}

            {/* Instant Editorial Feedback Stage (Screen 04) */}
            {feedback && (
              <div className="w-full max-w-[460px] mx-auto text-center space-y-5 lexi-pop">
                {/* Status Line */}
                <div className="inline-flex items-center gap-2 text-[14px] font-medium">
                  {feedback.result === "correct" || feedback.result === "hinted_correct" ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-[var(--correct)]" />
                      <span className="text-[var(--correct)]">
                        {feedback.result === "hinted_correct" ? "借助提示答对" : "回答正确"}
                      </span>
                    </>
                  ) : feedback.result === "unfamiliar" ? (
                    <>
                      <HelpCircle className="h-4 w-4 text-[var(--unfamiliar)]" />
                      <span className="text-[var(--unfamiliar)]">已加入不熟词</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-4 w-4 text-[var(--terracotta)]" />
                      <span className="text-[var(--terracotta)]">
                        {transposition
                          ? "再看一下字母顺序"
                          : feedback.grade?.feedbackMessage || "拼写有误，已记入错词本"}
                      </span>
                    </>
                  )}
                </div>

                {/* Wrong User Input with Terracotta Underline (Screen 04) */}
                {feedback.result === "wrong" && feedback.userAnswer && (
                  <div className="font-en text-[24px] sm:text-[28px] text-[var(--text-secondary)] tracking-wide">
                    {transposition ? (
                      <>
                        <span>{feedback.userAnswer.slice(0, transposition.start)}</span>
                        <span className="border-b-2 border-[var(--terracotta)] text-[var(--terracotta)] pb-0.5">
                          {feedback.userAnswer.slice(transposition.start, transposition.end)}
                        </span>
                        <span>{feedback.userAnswer.slice(transposition.end)}</span>
                      </>
                    ) : feedback.grade?.spellingDiff ? (
                      <span className="inline-flex flex-wrap justify-center gap-0.5">
                        {feedback.grade.spellingDiff
                          .filter((s) => s.op !== "missing")
                          .map((seg, i) => (
                            <span
                              key={i}
                              className={cn(
                                seg.op === "wrong" &&
                                  "border-b-2 border-[var(--terracotta)] text-[var(--terracotta)]",
                                seg.op === "extra" &&
                                  "line-through text-[var(--terracotta)]/80"
                              )}
                            >
                              {seg.char}
                            </span>
                          ))}
                      </span>
                    ) : (
                      <span className="line-through text-[var(--terracotta)]">
                        {feedback.userAnswer}
                      </span>
                    )}
                  </div>
                )}

                {/* Correct Answer in Large Editorial Serif with Mint Highlight (Screen 04) */}
                <div className="space-y-2.5">
                  <div className="font-en text-[40px] sm:text-[50px] font-normal leading-tight text-[var(--text-primary)] tracking-wide break-words">
                    {transposition ? (
                      <>
                        <span>{word.word.slice(0, transposition.start)}</span>
                        <span className="bg-[var(--brand-soft)] text-[var(--brand)] px-1 rounded">
                          {word.word.slice(transposition.start, transposition.end)}
                        </span>
                        <span>{word.word.slice(transposition.end)}</span>
                      </>
                    ) : (
                      word.word
                    )}
                  </div>

                  {/* Phonetic + Pronunciation + Expandable Homophonic (Screen 04) */}
                  <div className="inline-flex flex-wrap items-center justify-center gap-3 text-[14px] text-[var(--text-secondary)]">
                    <PronunciationButton word={word.word} size="sm" label={`/${word.phonetic}/`} />
                    {showHomophonic && word.chinese_pronunciation && (
                      <>
                        <span aria-hidden="true" className="text-[var(--border-subtle)]">|</span>
                        <button
                          type="button"
                          onClick={() => setShowFeedbackHomophonic((v) => !v)}
                          className="inline-flex items-center gap-1 hover:text-[var(--brand)] cursor-pointer transition-colors"
                        >
                          <span>
                            {showFeedbackHomophonic
                              ? `谐音：${word.chinese_pronunciation}`
                              : "查看谐音"}
                          </span>
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 transition-transform",
                              showFeedbackHomophonic && "rotate-180"
                            )}
                          />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Show Chinese meaning when in en2zh / listen / unfamiliar */}
                  {qType !== "zh2en" && (
                    <p className="text-[16px] font-medium text-[var(--text-primary)] pt-1">
                      {word.meanings}
                    </p>
                  )}
                </div>

                {/* Optional Inline Reinforce Spelling Input (toggled by "再拼一次") */}
                {feedback.result === "wrong" && showReinforceBox && (
                  <form onSubmit={handleRetryReinforce} className="pt-1 space-y-2 lexi-enter">
                    <div className="flex gap-2">
                      <input
                        data-retry-input="true"
                        autoFocus
                        value={retryInput}
                        onChange={(e) => setRetryInput(e.target.value)}
                        placeholder={
                          qType === "en2zh"
                            ? "重新输入正确中文巩固（不覆盖错误记录）"
                            : "重新拼写一遍正确答案..."
                        }
                        className="flex-1 h-11 rounded-[10px] bg-[var(--bg-card)] border border-[var(--border-subtle)] px-3.5 text-[14px] text-[var(--text-primary)] focus:border-[var(--brand)] focus:outline-none"
                      />
                      <Button type="submit" variant="outline" size="md">
                        核对
                      </Button>
                    </div>
                    {retryStatus && (
                      <p className="text-[12.5px] text-[var(--brand)]">{retryStatus}</p>
                    )}
                  </form>
                )}

                {/* Manual Review Override for ambiguous Chinese / synonym answers */}
                {feedback.result === "wrong" &&
                  feedback.grade?.canRequestReview &&
                  !feedback.reviewRequested && (
                    <button
                      type="button"
                      onClick={handleRequestReview}
                      className="text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--brand)] underline underline-offset-4 cursor-pointer"
                    >
                      我的答案也正确？提交人工复核留痕
                    </button>
                  )}
                {feedback.reviewRequested && (
                  <p className="text-[12.5px] text-[var(--correct)]">
                    已记录人工复核标记（首次机判记录保持留痕）。
                  </p>
                )}

                {/* Action Row in Exact Same Position: [ 再拼一次 ]  [ 下一题 → ] (Screen 04) */}
                <div className="pt-3 grid grid-cols-12 gap-3">
                  {feedback.result === "wrong" ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        onClick={() => setShowReinforceBox((v) => !v)}
                        className="col-span-4 h-12 text-[14.5px] bg-[var(--bg-card)]"
                      >
                        再拼一次
                      </Button>
                      <Button
                        type="button"
                        size="lg"
                        loading={finishing}
                        onClick={goNext}
                        className="col-span-8 h-12 text-[15px]"
                      >
                        {session.completed_count >= session.planned_count
                          ? "查看结算报告"
                          : "下一题"}
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="lg"
                      loading={finishing}
                      onClick={goNext}
                      className="col-span-12 h-12 text-[15px]"
                    >
                      {session.completed_count >= session.planned_count
                        ? "完成练习，查看结算报告"
                        : "下一题"}
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Quiet Bottom Status & Shortcuts Bar (Screen 03 & 04) */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-page)]">
        <div className="max-w-[1136px] mx-auto px-4 sm:px-8 h-12 flex items-center justify-between text-[12.5px] text-[var(--text-tertiary)]">
          <button
            type="button"
            onClick={() => void syncControllerRef.current?.flushNow()}
            className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            {syncStatus.lastError ? (
              <>
                <CloudOff className="h-3.5 w-3.5 text-[var(--unfamiliar)]" />
                <span className="text-[var(--unfamiliar)]">
                  离线已暂存 {syncStatus.pendingCount} 题（点此重试）
                </span>
              </>
            ) : syncStatus.syncing || syncStatus.pendingCount > 0 ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>正在同步 {syncStatus.pendingCount} 题...</span>
              </>
            ) : (
              <>
                <Cloud className="h-3.5 w-3.5 text-[var(--brand)]" />
                <span>进度已保存</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowShortcutsModal((v) => !v)}
            className="hidden sm:inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <Keyboard className="h-3.5 w-3.5" />
            <span>快捷键</span>
          </button>
        </div>
      </footer>

      {/* Optional Keyboard Shortcuts Popover */}
      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4"
          onClick={() => setShowShortcutsModal(false)}
        >
          <div
            className="w-full max-w-xs rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] p-5 space-y-3 shadow-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">键盘快捷键</h3>
            <div className="space-y-2 text-[13px] text-[var(--text-secondary)]">
              {[
                ["Enter", "提交答案 / 下一题"],
                ["Alt + P", "播放读音"],
                ["Alt + H", "显示提示"],
                ["Alt + U", "标记不熟"],
                ["Alt + S", "收藏单词"],
                ["Esc", "暂停 / 继续"],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between">
                  <kbd className="px-2 py-0.5 rounded bg-[var(--bg-subtle)] font-mono text-[12px] text-[var(--text-primary)]">
                    {k}
                  </kbd>
                  <span>{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
