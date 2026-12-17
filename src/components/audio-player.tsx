"use client";

import React, { useCallback, useRef, useState } from "react";
import { Volume2, VolumeX, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface AudioPlayerProps {
  word: string;
  accent?: "en-US" | "en-GB";
  rate?: number;
  size?: "sm" | "md" | "lg";
  label?: string;
  showControls?: boolean;
  className?: string;
  onStatusChange?: (status: string | null) => void;
}

const clientAudioUrlCache = new Map<string, string | null>();
const inflightAudioUrl = new Map<string, Promise<string | null>>();
const preloadedAudioElements = new Map<string, HTMLAudioElement>();
const MAX_PRELOADED_AUDIO = 60;

// Shared active audio handle so switching words IMMEDIATELY stops the previous word's playback
let activeAudioEl: HTMLAudioElement | null = null;

export function stopActivePronunciation(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

async function resolveAudioUrl(word: string, accent: "en-US" | "en-GB"): Promise<string | null> {
  const cacheKey = `${word.toLowerCase()}:${accent}`;
  const cached = clientAudioUrlCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const inflight = inflightAudioUrl.get(cacheKey);
  if (inflight) return inflight;

  const p = (async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(
          `/api/audio/${encodeURIComponent(word)}?accent=${encodeURIComponent(accent)}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const json = (await res.json()) as { audioUrl: string | null };
          const url = json.audioUrl ?? null;
          clientAudioUrlCache.set(cacheKey, url);
          return url;
        }
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      // Graceful fallback
    }
    clientAudioUrlCache.set(cacheKey, null);
    return null;
  })().finally(() => {
    inflightAudioUrl.delete(cacheKey);
  });

  inflightAudioUrl.set(cacheKey, p);
  return p;
}

/**
 * Preload the next 2–3 words' audio in the background so playback starts in <100ms
 * and never blocks question transitions.
 */
export function preloadWordsAudio(words: string[], accent: "en-US" | "en-GB" = "en-US"): void {
  if (typeof window === "undefined") return;
  for (const w of words) {
    if (!w) continue;
    const cacheKey = `${w.toLowerCase()}:${accent}`;
    if (preloadedAudioElements.has(cacheKey)) continue;
    void resolveAudioUrl(w, accent).then((url) => {
      if (!url || preloadedAudioElements.has(cacheKey)) return;
      try {
        const audio = new Audio();
        audio.preload = "auto";
        audio.src = url;
        if (preloadedAudioElements.size >= MAX_PRELOADED_AUDIO) {
          const oldest = preloadedAudioElements.keys().next().value;
          if (oldest) preloadedAudioElements.delete(oldest);
        }
        preloadedAudioElements.set(cacheKey, audio);
      } catch {
        // Ignore
      }
    });
  }
}

/**
 * Subtle, non-intrusive Web Audio positive chime (respects sound toggle, zero external assets).
 */
let sharedAudioCtx: AudioContext | null = null;
export function playFeedbackTone(kind: "correct" | "complete"): void {
  if (typeof window === "undefined") return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume();
    }
    const now = sharedAudioCtx.currentTime;
    const notes = kind === "complete" ? [523.25, 659.25, 783.99] : [587.33, 783.99];
    notes.forEach((freq, idx) => {
      if (!sharedAudioCtx) return;
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.16);
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.18);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

export function useWordSpeech() {
  const playSeqRef = useRef(0);

  const speak = useCallback(
    async (
      word: string,
      options: {
        accent?: "en-US" | "en-GB";
        rate?: number;
        onFallbackNotice?: (msg: string) => void;
      } = {}
    ): Promise<boolean> => {
      const accent = options.accent || "en-US";
      const rate = options.rate ?? 0.9;
      const cacheKey = `${word.toLowerCase()}:${accent}`;
      const seq = ++playSeqRef.current;

      stopActivePronunciation();

      // 1. Instant playback if audio element was already preloaded
      const preloaded = preloadedAudioElements.get(cacheKey);
      if (preloaded) {
        try {
          preloaded.currentTime = 0;
          preloaded.playbackRate = Math.min(1.5, Math.max(0.5, rate));
          activeAudioEl = preloaded;
          await preloaded.play();
          return true;
        } catch {
          // Fall through to fresh URL / Web Speech
        }
      }

      // 2. Resolve audio URL (cached or quick fetch)
      const audioUrl = await resolveAudioUrl(word, accent);
      if (seq !== playSeqRef.current) return true; // Superseded by next word

      if (audioUrl) {
        try {
          const audio = new Audio(audioUrl);
          audio.playbackRate = Math.min(1.5, Math.max(0.5, rate));
          preloadedAudioElements.set(cacheKey, audio);
          activeAudioEl = audio;
          await audio.play();
          return true;
        } catch {
          // Fall through to Web Speech API
        }
      }

      if (seq !== playSeqRef.current) return true;

      // 3. Browser Web Speech API fallback (instant, zero network needed)
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          const synth = window.speechSynthesis;
          const voices = synth.getVoices();
          const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("en"));

          const preferred =
            englishVoices.find((v) => v.lang.toLowerCase() === accent.toLowerCase()) ||
            englishVoices[0];

          const utter = new SpeechSynthesisUtterance(word);
          utter.lang = accent;
          utter.rate = Math.min(1.5, Math.max(0.5, rate));
          if (preferred) utter.voice = preferred;

          return await new Promise<boolean>((resolve) => {
            utter.onend = () => resolve(true);
            utter.onerror = (ev) => {
              if (ev.error === "interrupted" || ev.error === "canceled") {
                resolve(true);
              } else {
                options.onFallbackNotice?.(
                  "当前设备未检测到可用英语语音包，建议在系统语音设置中安装英语语音或使用音标辅助拼写。"
                );
                resolve(false);
              }
            };
            synth.speak(utter);
          });
        } catch {
          options.onFallbackNotice?.("当前浏览器暂不支持语音朗读，请参考国际音标与中文谐音。");
          return false;
        }
      }

      options.onFallbackNotice?.("当前设备不支持音频朗读，请参考国际音标学习发音。");
      return false;
    },
    []
  );

  return { speak, stop: stopActivePronunciation };
}

export function PronunciationButton({
  word,
  accent: initialAccent = "en-US",
  rate: initialRate = 0.9,
  size = "sm",
  label,
  showControls = false,
  className,
  onStatusChange,
}: AudioPlayerProps) {
  const { speak } = useWordSpeech();
  const [playing, setPlaying] = useState(false);
  const [accent, setAccent] = useState<"en-US" | "en-GB">(initialAccent);
  const [slowMode, setSlowMode] = useState(initialRate <= 0.72);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handlePlay = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setPlaying(true);
    setErrorMsg(null);
    onStatusChange?.(null);

    const effectiveRate = slowMode ? 0.65 : initialRate;
    await speak(word, {
      accent,
      rate: effectiveRate,
      onFallbackNotice: (msg) => {
        setErrorMsg(msg);
        onStatusChange?.(msg);
      },
    });
    setPlaying(false);
  };

  return (
    <div className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      <button
        type="button"
        onClick={handlePlay}
        title={`播放 ${word} 发音 (${accent === "en-US" ? "美音" : "英音"})`}
        aria-label={`播放 ${word} 读音`}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--brand)] hover:border-[var(--brand)] hover:bg-[var(--brand-soft)] transition-colors cursor-pointer",
          size === "sm" && "h-8 px-2.5 text-xs",
          size === "md" && "h-9 px-3.5 text-sm",
          size === "lg" && "h-11 px-4 text-sm font-medium"
        )}
      >
        {playing ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : errorMsg ? (
          <VolumeX className="h-3.5 w-3.5 text-[var(--unfamiliar)]" />
        ) : (
          <Volume2 className="h-3.5 w-3.5" />
        )}
        {label && <span>{label}</span>}
      </button>

      {showControls && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setAccent((prev) => (prev === "en-US" ? "en-GB" : "en-US"));
            }}
            className="h-8 px-2.5 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--brand)] cursor-pointer"
          >
            {accent === "en-US" ? "美音" : "英音"}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSlowMode((prev) => !prev);
            }}
            className={cn(
              "h-8 px-2.5 rounded-lg text-xs border transition-colors cursor-pointer",
              slowMode
                ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            {slowMode ? "慢速 0.65x" : "常速"}
          </button>
        </>
      )}

      {errorMsg && <span className="text-xs text-[var(--unfamiliar)]">{errorMsg}</span>}
    </div>
  );
}
