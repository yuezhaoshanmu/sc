import { NextResponse } from "next/server";
import { CORPUS_VERSION, getCorpusBundle } from "@/lib/supabase/queries";

export async function GET() {
  try {
    const bundle = await getCorpusBundle();
    return NextResponse.json(
      {
        version: CORPUS_VERSION,
        total: bundle.compact.length,
        levelTotals: bundle.levelTotals,
        highFreqTotal: bundle.highFreqTotal,
        words: bundle.compact,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
          ETag: `"${CORPUS_VERSION}"`,
        },
      }
    );
  } catch (err) {
    console.error("Corpus index GET error:", err);
    return NextResponse.json({ error: "加载词库索引失败" }, { status: 500 });
  }
}
