import { NextResponse } from "next/server";
import { getCorpusBundle } from "@/lib/supabase/queries";
import { isSupabaseConfigured } from "@/lib/supabase/server";

const g = globalThis as unknown as {
  __lexiAudioCache?: Map<string, { us: string | null; uk: string | null; expiresAt: number }>;
};

const audioCache =
  g.__lexiAudioCache ??
  (g.__lexiAudioCache = new Map<string, { us: string | null; uk: string | null; expiresAt: number }>());

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
};

export async function GET(
  request: Request,
  context: { params: Promise<{ word: string }> }
) {
  const { word: rawWord } = await context.params;
  const word = decodeURIComponent(rawWord || "").trim().toLowerCase();
  if (!word || !/^[a-zA-Z\-'\s]{1,50}$/.test(word)) {
    return NextResponse.json({ error: "Invalid word" }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const accent = searchParams.get("accent") === "en-GB" ? "uk" : "us";

  // 1. Zero-DB-RTT check against in-memory corpus cache
  if (isSupabaseConfigured()) {
    try {
      const bundle = await getCorpusBundle();
      const record = bundle.byLower.get(word);
      if (record?.audio_url) {
        return NextResponse.json(
          { word, accent, audioUrl: record.audio_url, source: "supabase_storage" },
          { headers: CACHE_HEADERS }
        );
      }
    } catch {
      // Fall through
    }
  }

  // 2. Check persistent in-memory dictionary audio cache
  const cached = audioCache.get(word);
  if (cached && cached.expiresAt > Date.now()) {
    const url = accent === "uk" ? cached.uk || cached.us : cached.us || cached.uk;
    return NextResponse.json(
      { word, accent, audioUrl: url, source: url ? "dictionary_api" : "web_speech_fallback" },
      { headers: CACHE_HEADERS }
    );
  }

  // 3. Query free open Dictionary API with tight 2.5s timeout so it never stalls
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      { signal: AbortSignal.timeout(2500) }
    );
    if (res.ok) {
      const json = (await res.json()) as Array<{ phonetics?: Array<{ audio?: string }> }>;
      let usUrl: string | null = null;
      let ukUrl: string | null = null;
      let anyUrl: string | null = null;

      for (const entry of json) {
        for (const p of entry.phonetics || []) {
          const a = p.audio?.trim();
          if (!a) continue;
          const full = a.startsWith("//") ? `https:${a}` : a;
          if (!anyUrl) anyUrl = full;
          if (full.includes("-us.") || full.includes("/us/")) usUrl = usUrl || full;
          if (full.includes("-uk.") || full.includes("/uk/")) ukUrl = ukUrl || full;
        }
      }

      const finalUs = usUrl || anyUrl;
      const finalUk = ukUrl || anyUrl;
      audioCache.set(word, {
        us: finalUs,
        uk: finalUk,
        expiresAt: Date.now() + 24 * 3600_000,
      });

      const chosen = accent === "uk" ? finalUk || finalUs : finalUs || finalUk;
      return NextResponse.json(
        { word, accent, audioUrl: chosen, source: chosen ? "dictionary_api" : "web_speech_fallback" },
        { headers: CACHE_HEADERS }
      );
    }
  } catch {
    // Cache negative result briefly (10 min) to avoid hammering slow endpoints
    audioCache.set(word, { us: null, uk: null, expiresAt: Date.now() + 10 * 60_000 });
  }

  return NextResponse.json(
    { word, accent, audioUrl: null, source: "web_speech_fallback" },
    { headers: CACHE_HEADERS }
  );
}
