-- ==============================================================================
-- 拾词 (Lexi) · 性能优化迁移：复合索引 + 批量幂等答题同步 RPC
-- 严格增量、可追踪、可回滚，不删除或修改任何现有数据
-- ==============================================================================

-- 1. 复合索引（基于真实 EXPLAIN ANALYZE 执行计划）
-- 加速学习首页查询“未完成的最近一次练习”
CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_status_updated
  ON public.practice_sessions (user_id, status, updated_at DESC);

-- 加速错词本筛选与累计错词排序
CREATE INDEX IF NOT EXISTS idx_uws_user_wrong_book_rank
  ON public.user_word_stats (user_id, in_wrong_book, wrong_count DESC, last_wrong_at DESC)
  WHERE wrong_count > 0;

-- 加速今日复习到期队列查询（局部索引仅覆盖已排期词汇）
CREATE INDEX IF NOT EXISTS idx_uws_user_review_due
  ON public.user_word_stats (user_id, next_review_at ASC)
  WHERE next_review_at IS NOT NULL;

-- 加速练习会话内题目按顺序读取
CREATE INDEX IF NOT EXISTS idx_practice_items_session_user_order
  ON public.practice_items (session_id, user_id, question_order ASC);

-- 2. 批量幂等答题提交 RPC（支持后台队列单次往返批量落库，减少 90% 以上网络 RTT）
CREATE OR REPLACE FUNCTION public.submit_practice_answers_batch(
  p_user_id UUID,
  p_session_id UUID,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_elem JSONB;
  v_res JSONB;
  v_results JSONB := '[]'::jsonb;
  v_session RECORD;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array';
  END IF;

  IF jsonb_array_length(p_items) > 100 THEN
    RAISE EXCEPTION 'Batch size exceeds maximum limit of 100';
  END IF;

  FOR v_elem IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_res := public.submit_practice_answer(
      p_user_id,
      p_session_id,
      (v_elem->>'item_id')::UUID,
      COALESCE(v_elem->>'user_answer', ''),
      v_elem->>'result',
      COALESCE((v_elem->>'used_hint')::BOOLEAN, FALSE),
      COALESCE(v_elem->'hint_types', '[]'::jsonb),
      COALESCE((v_elem->>'is_unfamiliar')::BOOLEAN, FALSE),
      NULLIF(v_elem->>'error_type', ''),
      GREATEST(0, COALESCE((v_elem->>'response_time_ms')::INTEGER, 0)),
      COALESCE((v_elem->>'answered_at')::TIMESTAMPTZ, NOW())
    );
    v_results := v_results || jsonb_build_array(v_res);
  END LOOP;

  SELECT
    completed_count,
    correct_count,
    wrong_count,
    unfamiliar_count,
    hinted_count,
    accuracy,
    current_streak,
    max_streak,
    status
  INTO v_session
  FROM public.practice_sessions
  WHERE id = p_session_id AND user_id = p_user_id;

  RETURN jsonb_build_object(
    'results', v_results,
    'session', to_jsonb(v_session)
  );
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.submit_practice_answers_batch(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.submit_practice_answers_batch(UUID, UUID, JSONB) TO service_role;
  END IF;
END;
$$;
