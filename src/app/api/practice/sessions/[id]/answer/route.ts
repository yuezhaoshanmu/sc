import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AuthError, requireAuthenticatedUser } from "@/lib/supabase/auth-helpers";
import { findCorpusSynonymsFast, getCorpusBundle } from "@/lib/supabase/queries";
import { gradeChineseAnswer, gradeEnglishAnswer, type GradeResult } from "@/lib/grading/evaluator";
import type { AnswerResult, WordRecord } from "@/lib/types";

const singleSubmitSchema = z.object({
  eventId: z.string().min(4).max(100).optional(),
  itemId: z.string().uuid(),
  action: z.enum(["submit", "unfamiliar", "flashcard", "retry_reinforce"]),
  userAnswer: z.string().optional().default(""),
  usedHint: z.boolean().optional().default(false),
  hintTypes: z.array(z.string()).optional().default([]),
  flashcardRating: z.enum(["mastered", "vague", "unfamiliar", "unknown"]).optional(),
  responseTimeMs: z.number().int().min(0).max(3600000).optional().default(0),
  answeredAt: z.string().datetime().optional(),
});

const batchSubmitSchema = z.object({
  items: z.array(singleSubmitSchema).min(1).max(100),
});

function evaluateAuthoritatively(
  input: z.infer<typeof singleSubmitSchema>,
  questionType: string,
  word: WordRecord,
  synonyms: string[]
): {
  result: Exclude<AnswerResult, "pending">;
  isUnfamiliar: boolean;
  grade: GradeResult | null;
  errorType: string | null;
} {
  if (input.action === "unfamiliar") {
    return {
      result: "unfamiliar",
      isUnfamiliar: true,
      grade: null,
      errorType: "marked_unfamiliar",
    };
  }

  if (input.action === "flashcard") {
    if (input.flashcardRating === "mastered") {
      return {
        result: input.usedHint ? "hinted_correct" : "correct",
        isUnfamiliar: false,
        grade: null,
        errorType: null,
      };
    }
    if (input.flashcardRating === "vague") {
      return {
        result: "hinted_correct",
        isUnfamiliar: false,
        grade: null,
        errorType: null,
      };
    }
    if (input.flashcardRating === "unfamiliar") {
      return {
        result: "unfamiliar",
        isUnfamiliar: true,
        grade: null,
        errorType: "flashcard_unfamiliar",
      };
    }
    return {
      result: "wrong",
      isUnfamiliar: false,
      grade: null,
      errorType: "flashcard_unknown",
    };
  }

  const grade =
    questionType === "en2zh"
      ? gradeChineseAnswer(input.userAnswer, word)
      : gradeEnglishAnswer(input.userAnswer, word, synonyms);

  if (grade.isCorrect) {
    return {
      result: input.usedHint ? "hinted_correct" : "correct",
      isUnfamiliar: false,
      grade,
      errorType: null,
    };
  }

  return {
    result: "wrong",
    isUnfamiliar: false,
    grade,
    errorType: grade.errorType,
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuthenticatedUser();
    const { id: sessionId } = await context.params;
    const body = await request.json();

    const admin = createAdminSupabaseClient();
    const bundle = await getCorpusBundle();

    // ------------------------------------------------------------------
    // BATCH PATH: `{ items: [...] }` -> 1 DB lookup + 1 atomic batch RPC
    // ------------------------------------------------------------------
    if (body && Array.isArray(body.items)) {
      const parsedBatch = batchSubmitSchema.safeParse(body);
      if (!parsedBatch.success) {
        return NextResponse.json({ error: "批量提交参数格式错误" }, { status: 400 });
      }

      const incoming = parsedBatch.data.items;
      const itemIds = Array.from(new Set(incoming.map((x) => x.itemId)));

      const { data: dbItems, error: itemsErr } = await admin
        .from("practice_items")
        .select("id, word_id, question_type, result, retry_correct_count")
        .eq("session_id", sessionId)
        .eq("user_id", ctx.userId)
        .in("id", itemIds);

      if (itemsErr) {
        return NextResponse.json({ error: "读取题目信息失败" }, { status: 500 });
      }

      const itemMap = new Map((dbItems || []).map((it) => [it.id, it]));
      const rpcBatchPayload: Array<Record<string, unknown>> = [];
      const ackEventIds: string[] = [];
      const retryPromises: Promise<unknown>[] = [];

      for (const entry of incoming) {
        const dbItem = itemMap.get(entry.itemId);
        if (!dbItem) continue;
        const word = bundle.byId.get(dbItem.word_id);
        if (!word) continue;

        if (entry.eventId) ackEventIds.push(entry.eventId);

        if (entry.action === "retry_reinforce") {
          const grade =
            dbItem.question_type === "en2zh"
              ? gradeChineseAnswer(entry.userAnswer, word)
              : gradeEnglishAnswer(entry.userAnswer, word);
          if (grade.isCorrect) {
            retryPromises.push(
              Promise.resolve(
                admin
                  .from("practice_items")
                  .update({ retry_correct_count: (dbItem.retry_correct_count || 0) + 1 })
                  .eq("id", dbItem.id)
              )
            );
          }
          continue;
        }

        const synonyms =
          dbItem.question_type === "en2zh" ? [] : findCorpusSynonymsFast(word, bundle);
        const evaluated = evaluateAuthoritatively(entry, dbItem.question_type, word, synonyms);

        rpcBatchPayload.push({
          item_id: entry.itemId,
          user_answer: entry.userAnswer,
          result: evaluated.result,
          used_hint: entry.usedHint,
          hint_types: entry.hintTypes,
          is_unfamiliar: evaluated.isUnfamiliar,
          error_type: evaluated.errorType,
          response_time_ms: entry.responseTimeMs,
          answered_at: entry.answeredAt || new Date().toISOString(),
        });
      }

      if (retryPromises.length > 0) {
        await Promise.all(retryPromises);
      }

      let batchResult: Record<string, unknown> = { results: [], session: null };
      if (rpcBatchPayload.length > 0) {
        const { data: rpcData, error: rpcErr } = await admin.rpc(
          "submit_practice_answers_batch",
          {
            p_user_id: ctx.userId,
            p_session_id: sessionId,
            p_items: rpcBatchPayload,
          }
        );

        if (rpcErr) {
          console.error("submit_practice_answers_batch RPC error:", rpcErr);
          return NextResponse.json({ error: "批量保存答题结果失败，请重试" }, { status: 500 });
        }
        batchResult = (rpcData as Record<string, unknown>) || batchResult;
      }

      return NextResponse.json({
        ok: true,
        syncedCount: rpcBatchPayload.length,
        ackEventIds,
        ...batchResult,
      });
    }

    // ------------------------------------------------------------------
    // SINGLE ITEM PATH (backward compatible, zero redundant DB queries!)
    // ------------------------------------------------------------------
    const parsed = singleSubmitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "提交参数格式错误" }, { status: 400 });
    }

    const entry = parsed.data;
    const { data: item, error: itemErr } = await admin
      .from("practice_items")
      .select("id, word_id, question_type, result, retry_correct_count")
      .eq("id", entry.itemId)
      .eq("session_id", sessionId)
      .eq("user_id", ctx.userId)
      .maybeSingle();

    if (itemErr || !item) {
      return NextResponse.json({ error: "未找到该题目" }, { status: 404 });
    }

    const word = bundle.byId.get(item.word_id);
    if (!word) {
      return NextResponse.json({ error: "未找到对应单词" }, { status: 404 });
    }

    if (entry.action === "retry_reinforce") {
      const grade =
        item.question_type === "en2zh"
          ? gradeChineseAnswer(entry.userAnswer, word)
          : gradeEnglishAnswer(entry.userAnswer, word);

      if (grade.isCorrect) {
        await admin
          .from("practice_items")
          .update({ retry_correct_count: (item.retry_correct_count || 0) + 1 })
          .eq("id", item.id);
      }

      return NextResponse.json({
        reinforceOnly: true,
        grade,
      });
    }

    const synonyms = item.question_type === "en2zh" ? [] : findCorpusSynonymsFast(word, bundle);
    const evaluated = evaluateAuthoritatively(entry, item.question_type, word, synonyms);

    const { data: rpcData, error: rpcErr } = await admin.rpc("submit_practice_answer", {
      p_user_id: ctx.userId,
      p_session_id: sessionId,
      p_item_id: entry.itemId,
      p_user_answer: entry.userAnswer,
      p_result: evaluated.result,
      p_used_hint: entry.usedHint,
      p_hint_types: entry.hintTypes,
      p_is_unfamiliar: evaluated.isUnfamiliar,
      p_error_type: evaluated.errorType,
      p_response_time_ms: entry.responseTimeMs,
      ...(entry.answeredAt ? { p_now: entry.answeredAt } : {}),
    });

    if (rpcErr) {
      console.error("submit_practice_answer RPC error:", rpcErr);
      return NextResponse.json({ error: "保存答题结果失败，请重试" }, { status: 500 });
    }

    return NextResponse.json({
      ...(rpcData as Record<string, unknown>),
      grade: evaluated.grade,
      eventId: entry.eventId,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("Answer submit error:", err);
    return NextResponse.json({ error: "提交答案失败" }, { status: 500 });
  }
}
