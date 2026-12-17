import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import {
  fetchUserFavoriteIds,
  fetchUserWordStatsMap,
  findCorpusSynonymsFast,
  getCorpusBundle,
} from "@/lib/supabase/queries";
import { generatePracticePlan } from "@/lib/practice/generator";
import { MODE_LABELS } from "@/lib/constants";
import type { PracticePreferences, WordWithUserStat } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { searchParams } = new URL(request.url);
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 50)));
    const status = searchParams.get("status");

    const admin = createAdminSupabaseClient();
    let query = admin
      .from("practice_sessions")
      .select(
        "id, user_id, title, mode, planned_count, completed_count, correct_count, wrong_count, unfamiliar_count, hinted_count, accuracy, active_duration_seconds, current_index, max_streak, current_streak, started_at, finished_at, status"
      )
      .eq("user_id", ctx.userId)
      .order("started_at", { ascending: false })
      .limit(limit);

    if (status) {
      query = query.eq("status", status);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ error: "读取练习历史失败" }, { status: 500 });
    }

    return NextResponse.json({ sessions: data ?? [] });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "读取练习历史失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireAuthenticatedUser();
    const body = (await request.json()) as {
      title?: string;
      preferences: PracticePreferences;
      savePreferences?: boolean;
    };

    const prefs = body.preferences;
    if (!prefs || !prefs.mode) {
      return NextResponse.json({ error: "缺少练习配置参数" }, { status: 400 });
    }

    const [bundle, statsMap, favSet] = await Promise.all([
      getCorpusBundle(),
      fetchUserWordStatsMap(ctx.userId),
      fetchUserFavoriteIds(ctx.userId),
    ]);

    const allWords: WordWithUserStat[] = bundle.words.map((w) => ({
      ...w,
      user_stat: statsMap.get(w.id) ?? null,
      is_favorite: favSet.has(w.id),
    }));

    const plan = generatePracticePlan(allWords, prefs, ctx.profile.exam_date);

    if (plan.words.length === 0) {
      return NextResponse.json(
        {
          error: plan.warnings[0] || "当前筛选条件下没有可练习的单词",
          availableCount: 0,
        },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();
    const defaultTitle =
      body.title?.trim() || `${MODE_LABELS[prefs.mode]?.short || "单词练习"} · ${plan.words.length}词`;

    // Run session creation & preference save in PARALLEL (eliminates 1 full serial round-trip)
    const shouldSavePrefs = body.savePreferences !== false && !prefs.scopes.includes("custom_ids");
    const [{ data: session, error: sessErr }] = await Promise.all([
      admin
        .from("practice_sessions")
        .insert({
          user_id: ctx.userId,
          title: defaultTitle,
          mode: prefs.mode,
          settings: prefs,
          planned_count: plan.words.length,
          status: "in_progress",
        })
        .select("*")
        .single(),
      shouldSavePrefs
        ? admin
            .from("user_settings")
            .upsert(
              {
                user_id: ctx.userId,
                practice_preferences: prefs,
              },
              { onConflict: "user_id" }
            )
        : Promise.resolve(null),
    ]);

    if (sessErr || !session) {
      return NextResponse.json({ error: "创建练习会话失败" }, { status: 500 });
    }

    const itemsPayload = plan.words.map((w, idx) => {
      const qType = plan.questionTypes[idx];
      const promptSnapshot =
        qType === "zh2en"
          ? w.meanings
          : qType === "en2zh" || qType === "flashcard"
          ? w.word
          : "听读音拼写英文";
      const correctSnapshot = qType === "en2zh" ? w.meanings : w.word;

      return {
        session_id: session.id,
        user_id: ctx.userId,
        word_id: w.id,
        question_order: idx + 1,
        question_type: qType,
        prompt_snapshot: promptSnapshot,
        correct_answer_snapshot: correctSnapshot,
        result: "pending",
      };
    });

    const { data: insertedItems, error: itemsErr } = await admin
      .from("practice_items")
      .insert(itemsPayload)
      .select(
        "id, session_id, user_id, word_id, question_order, question_type, prompt_snapshot, user_answer, correct_answer_snapshot, result, error_type, used_hint, hint_types, is_unfamiliar, manual_review_approved, retry_correct_count, response_time_ms, answered_at"
      );

    if (itemsErr || !insertedItems) {
      await admin.from("practice_sessions").delete().eq("id", session.id);
      return NextResponse.json({ error: "生成练习题目失败" }, { status: 500 });
    }

    // Return preloaded lean items directly so Practice Room starts with ZERO extra GET round-trip!
    const enrichedItems = insertedItems
      .sort((a, b) => a.question_order - b.question_order)
      .map((it) => {
        const w = bundle.byId.get(it.word_id)!;
        return {
          ...it,
          word: {
            id: w.id,
            word: w.word,
            phonetic: w.phonetic,
            chinese_pronunciation: w.chinese_pronunciation,
            meanings: w.meanings,
            accepted_answers: w.accepted_answers,
            spelling_variants: w.spelling_variants,
            part_of_speech: w.part_of_speech,
            frequency_2021: w.frequency_2021,
            frequency_2022: w.frequency_2022,
            frequency_2023: w.frequency_2023,
            frequency_2024: w.frequency_2024,
            frequency_2025: w.frequency_2025,
            total_frequency: w.total_frequency,
            year_count: w.year_count,
            original_level: w.original_level,
            original_group: w.original_group,
            phrases: w.phrases,
            example_sentence: w.example_sentence,
            example_translation: w.example_translation,
            usage_note: w.usage_note,
            audio_url: w.audio_url,
          },
          synonyms: findCorpusSynonymsFast(w, bundle),
          is_favorite: favSet.has(it.word_id),
        };
      });

    return NextResponse.json({
      sessionId: session.id,
      session,
      items: enrichedItems,
      plannedCount: plan.words.length,
      warnings: plan.warnings,
      breakdown: plan.breakdown,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Create session error:", err);
    return NextResponse.json({ error: "创建练习失败，请稍后重试" }, { status: 500 });
  }
}
