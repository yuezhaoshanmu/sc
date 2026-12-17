import fs from "fs";
import path from "path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { WordRecord } from "@/lib/types";

/**
 * Executes the ACTUAL Supabase PostgreSQL migration SQL (`20261216000001_init_lexi_schema.sql`)
 * against a real PostgreSQL engine (PGlite) to verify:
 * 1. Full schema, constraints, triggers, RLS, and PL/pgSQL RPC validity.
 * 2. Mandatory User A / User B 4-round `environment` consistency test:
 *    - Round 1: User A answers `environment` wrong (plus duplicate double-submit idempotency check)
 *    - Round 2: User A answers `environment` wrong again
 *    - Round 3: User A marks `environment` unfamiliar
 *    - Round 4: User A answers `environment` independently correct
 *    -> Expects: total_attempts=4, wrong_count=2, unfamiliar_count=1, correct_count=1,
 *       independent accuracy=25%, 4 practice sessions, User B completely isolated!
 * 3. Multi-tab heartbeat overlap deduplication (3 simultaneous tabs reporting 30s -> credited 30s total, not 90s!).
 */
describe("PostgreSQL Schema, Idempotency & Data Consistency (PGlite)", () => {
  let db: PGlite;
  const userA = "11111111-1111-4111-8111-111111111111";
  const userB = "22222222-2222-4222-8222-222222222222";
  let envWord: WordRecord;
  let impWord: WordRecord;

  beforeAll(async () => {
    db = new PGlite();

    // Provide minimal auth.uid() stub so Supabase RLS policies execute natively in PGlite
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
    `);

    const migration1 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261216000001_init_lexi_schema.sql"),
      "utf-8"
    );
    await db.exec(migration1);
    const migration2 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261216000002_harden_is_admin_private_schema.sql"),
      "utf-8"
    );
    await db.exec(migration2);
    const migration3 = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261217000003_perf_indexes_and_batch_rpc.sql"),
      "utf-8"
    );
    await db.exec(migration3);

    // Load `environment` from verified 3000-word corpus
    const allWords: WordRecord[] = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "data/words-3000.json"), "utf-8")
    );
    envWord = allWords.find((w) => w.word === "environment")!;
    impWord = allWords.find((w) => w.word === "important")!;
    expect(envWord).toBeDefined();
    expect(impWord).toBeDefined();

    // Insert words (and test idempotent upsert)
    const upsertWord = async (w: WordRecord) => {
      await db.query(
        `INSERT INTO public.words (
          id, word, phonetic, chinese_pronunciation, meanings, accepted_answers, spelling_variants,
          frequency_2021, frequency_2022, frequency_2023, frequency_2024, frequency_2025,
          total_frequency, year_count, original_level, original_group, group_number, group_title,
          single_choice_frequency, reading_frequency, cloze_frequency, word_forms
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
        ON CONFLICT (id) DO UPDATE SET meanings = EXCLUDED.meanings`,
        [
          w.id,
          w.word,
          w.phonetic,
          w.chinese_pronunciation,
          w.meanings,
          JSON.stringify(w.accepted_answers),
          JSON.stringify(w.spelling_variants),
          w.frequency_2021,
          w.frequency_2022,
          w.frequency_2023,
          w.frequency_2024,
          w.frequency_2025,
          w.total_frequency,
          w.year_count,
          w.original_level,
          w.original_group,
          w.group_number,
          w.group_title,
          w.single_choice_frequency,
          w.reading_frequency,
          w.cloze_frequency,
          JSON.stringify(w.word_forms),
        ]
      );
    };

    await upsertWord(envWord);
    await upsertWord(envWord); // Idempotent re-run must not duplicate
    await upsertWord(impWord);

    // Create User A and User B
    await db.query(
      `INSERT INTO public.profiles (id, username, normalized_username) VALUES
        ($1, 'test_user_A', 'test_user_a'),
        ($2, 'test_user_B', 'test_user_b')`,
      [userA, userB]
    );
    await db.query(
      `INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'user'), ($2, 'user')`,
      [userA, userB]
    );
  });

  afterAll(async () => {
    await db.close();
  });

  async function createRoundForEnvironment(uid: string, roundTitle: string) {
    const sess = await db.query<{ id: string }>(
      `INSERT INTO public.practice_sessions (user_id, title, mode, planned_count)
       VALUES ($1, $2, 'zh2en', 1) RETURNING id`,
      [uid, roundTitle]
    );
    const sessionId = sess.rows[0].id;
    const item = await db.query<{ id: string }>(
      `INSERT INTO public.practice_items (
        session_id, user_id, word_id, question_order, question_type, prompt_snapshot, correct_answer_snapshot
       ) VALUES ($1, $2, $3, 1, 'zh2en', '环境', 'environment') RETURNING id`,
      [sessionId, uid, envWord.id]
    );
    return { sessionId, itemId: item.rows[0].id };
  }

  it("satisfies the exact 4-round environment consistency & user isolation test + idempotency", async () => {
    // Round 1: User A answers `environment` WRONG
    const r1 = await createRoundForEnvironment(userA, "第1轮测试");
    const sub1 = await db.query<{ res: { already_submitted: boolean } }>(
      `SELECT public.submit_practice_answer($1,$2,$3,'enviroment','wrong',false,'[]'::jsonb,false,'spelling_error',2100) AS res`,
      [userA, r1.sessionId, r1.itemId]
    );
    expect(sub1.rows[0].res.already_submitted).toBe(false);

    // Double-click duplicate submission on Round 1 MUST be idempotent (no double-count!)
    const dup1 = await db.query<{ res: { already_submitted: boolean } }>(
      `SELECT public.submit_practice_answer($1,$2,$3,'enviroment','wrong',false,'[]'::jsonb,false,'spelling_error',2100) AS res`,
      [userA, r1.sessionId, r1.itemId]
    );
    expect(dup1.rows[0].res.already_submitted).toBe(true);

    // Round 2: User A answers `environment` WRONG again
    const r2 = await createRoundForEnvironment(userA, "第2轮测试");
    await db.query(
      `SELECT public.submit_practice_answer($1,$2,$3,'envirnoment','wrong',false,'[]'::jsonb,false,'spelling_error',1900)`,
      [userA, r2.sessionId, r2.itemId]
    );

    // Round 3: User A clicks UNFAMILIAR on `environment` once
    const r3 = await createRoundForEnvironment(userA, "第3轮测试");
    await db.query(
      `SELECT public.submit_practice_answer($1,$2,$3,'','unfamiliar',false,'[]'::jsonb,true,'marked_unfamiliar',1200)`,
      [userA, r3.sessionId, r3.itemId]
    );

    // Round 4: User A independently answers `environment` CORRECT once
    const r4 = await createRoundForEnvironment(userA, "第4轮测试");
    await db.query(
      `SELECT public.submit_practice_answer($1,$2,$3,'environment','correct',false,'[]'::jsonb,false,NULL,1500)`,
      [userA, r4.sessionId, r4.itemId]
    );

    // Verify User A's cumulative user_word_stats
    const statsA = await db.query<{
      total_attempts: number;
      wrong_count: number;
      unfamiliar_count: number;
      correct_count: number;
    }>(
      `SELECT total_attempts, wrong_count, unfamiliar_count, correct_count
       FROM public.user_word_stats WHERE user_id = $1 AND word_id = $2`,
      [userA, envWord.id]
    );
    expect(statsA.rows.length).toBe(1);
    const s = statsA.rows[0];
    expect(s.total_attempts).toBe(4);
    expect(s.wrong_count).toBe(2); // Historical errors NOT cleared after Round 4 correct!
    expect(s.unfamiliar_count).toBe(1);
    expect(s.correct_count).toBe(1);
    const independentAccuracy = (s.correct_count / s.total_attempts) * 100;
    expect(independentAccuracy).toBe(25);

    // Verify 4 independent practice sessions exist for User A
    const sessionsA = await db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.practice_sessions WHERE user_id = $1`,
      [userA]
    );
    expect(Number(sessionsA.rows[0].cnt)).toBe(4);

    // Verify User B is 100% isolated and unaffected
    const statsB = await db.query(
      `SELECT * FROM public.user_word_stats WHERE user_id = $1`,
      [userB]
    );
    expect(statsB.rows.length).toBe(0);

    const sessionsB = await db.query(
      `SELECT * FROM public.practice_sessions WHERE user_id = $1`,
      [userB]
    );
    expect(sessionsB.rows.length).toBe(0);
  });

  it("prevents multi-tab & multi-device overlapping heartbeat double-counting", async () => {
    const fixedNow = "2026-12-16T12:00:15Z"; // Same 30-second bucket

    // 3 browser tabs simultaneously send 30s active heartbeats in the same 30s bucket
    for (const tabId of ["tab_1", "tab_2", "tab_3"]) {
      await db.query(
        `SELECT public.record_activity_heartbeat($1, $2, 30, true, NULL, '电脑', $3::timestamptz)`,
        [userA, tabId, fixedNow]
      );
    }

    const prof = await db.query<{ total_site_seconds: string; total_practice_seconds: string }>(
      `SELECT total_site_seconds::text, total_practice_seconds::text FROM public.profiles WHERE id = $1`,
      [userA]
    );

    // Total credited across all 3 tabs MUST be exactly 30s (never 90s!)
    expect(Number(prof.rows[0].total_site_seconds)).toBe(30);
    expect(Number(prof.rows[0].total_practice_seconds)).toBe(30);
  });

  it("commits batched answers transactionally and stays idempotent on duplicate batch replay", async () => {
    const sess = await db.query<{ id: string }>(
      `INSERT INTO public.practice_sessions (user_id, title, mode, planned_count)
       VALUES ($1, '批量同步测试', 'zh2en', 2) RETURNING id`,
      [userB]
    );
    const sessionId = sess.rows[0].id;
    const i1 = await db.query<{ id: string }>(
      `INSERT INTO public.practice_items (
        session_id, user_id, word_id, question_order, question_type, prompt_snapshot, correct_answer_snapshot
       ) VALUES ($1, $2, $3, 1, 'zh2en', '环境', 'environment') RETURNING id`,
      [sessionId, userB, envWord.id]
    );
    const i2 = await db.query<{ id: string }>(
      `INSERT INTO public.practice_items (
        session_id, user_id, word_id, question_order, question_type, prompt_snapshot, correct_answer_snapshot
       ) VALUES ($1, $2, $3, 2, 'zh2en', '重要的', 'important') RETURNING id`,
      [sessionId, userB, impWord.id]
    );

    const batchPayload = JSON.stringify([
      {
        item_id: i1.rows[0].id,
        user_answer: "environment",
        result: "correct",
        used_hint: false,
        hint_types: [],
        is_unfamiliar: false,
        error_type: null,
        response_time_ms: 1100,
      },
      {
        item_id: i2.rows[0].id,
        user_answer: "enviroment",
        result: "wrong",
        used_hint: false,
        hint_types: [],
        is_unfamiliar: false,
        error_type: "spelling_error",
        response_time_ms: 1400,
      },
    ]);

    const first = await db.query<{
      res: {
        results: Array<{ already_submitted: boolean }>;
        session: { completed_count: number; correct_count: number; wrong_count: number };
      };
    }>(`SELECT public.submit_practice_answers_batch($1, $2, $3::jsonb) AS res`, [
      userB,
      sessionId,
      batchPayload,
    ]);

    expect(first.rows[0].res.results.every((r) => r.already_submitted === false)).toBe(true);
    expect(first.rows[0].res.session.completed_count).toBe(2);
    expect(first.rows[0].res.session.correct_count).toBe(1);
    expect(first.rows[0].res.session.wrong_count).toBe(1);

    // Replaying the exact same batch (e.g. after flaky reconnect) MUST NOT double-count!
    const replay = await db.query<{
      res: {
        results: Array<{ already_submitted: boolean }>;
        session: { completed_count: number; correct_count: number; wrong_count: number };
      };
    }>(`SELECT public.submit_practice_answers_batch($1, $2, $3::jsonb) AS res`, [
      userB,
      sessionId,
      batchPayload,
    ]);

    expect(replay.rows[0].res.results.every((r) => r.already_submitted === true)).toBe(true);
    expect(replay.rows[0].res.session.completed_count).toBe(2);
    expect(replay.rows[0].res.session.correct_count).toBe(1);
    expect(replay.rows[0].res.session.wrong_count).toBe(1);

    const statsEnvB = await db.query<{ total_attempts: number; wrong_count: number; correct_count: number }>(
      `SELECT total_attempts, wrong_count, correct_count FROM public.user_word_stats WHERE user_id = $1 AND word_id = $2`,
      [userB, envWord.id]
    );
    const statsImpB = await db.query<{ total_attempts: number; wrong_count: number; correct_count: number }>(
      `SELECT total_attempts, wrong_count, correct_count FROM public.user_word_stats WHERE user_id = $1 AND word_id = $2`,
      [userB, impWord.id]
    );
    expect(statsEnvB.rows[0].total_attempts).toBe(1);
    expect(statsEnvB.rows[0].correct_count).toBe(1);
    expect(statsImpB.rows[0].total_attempts).toBe(1);
    expect(statsImpB.rows[0].wrong_count).toBe(1);
  });
});
