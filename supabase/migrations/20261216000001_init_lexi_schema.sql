-- ==============================================================================
-- 拾词 (Lexi) · 江西专升本英语智能背词平台
-- Supabase PostgreSQL 完整数据库迁移脚本
-- 包含：表结构、约束、索引、触发器、RLS 安全策略、幂等答题与心跳 RPC 函数
-- ==============================================================================

-- 1. 说明：PostgreSQL 13+ 内置 gen_random_uuid()，无需额外扩展即可生成 UUID

-- ==============================================================================
-- 2. 核心数据表
-- ==============================================================================

-- 2.1 用户资料表 (profiles)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL,
  normalized_username TEXT NOT NULL UNIQUE,
  avatar_url TEXT,
  daily_goal INTEGER NOT NULL DEFAULT 50 CHECK (daily_goal >= 5 AND daily_goal <= 500),
  exam_date DATE,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  login_count INTEGER NOT NULL DEFAULT 0 CHECK (login_count >= 0),
  total_site_seconds BIGINT NOT NULL DEFAULT 0 CHECK (total_site_seconds >= 0),
  total_practice_seconds BIGINT NOT NULL DEFAULT 0 CHECK (total_practice_seconds >= 0),
  last_login_at TIMESTAMPTZ,
  last_active_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT profiles_username_len CHECK (char_length(username) >= 2 AND char_length(username) <= 20)
);

CREATE INDEX IF NOT EXISTS idx_profiles_last_active_at ON public.profiles (last_active_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_profiles_created_at ON public.profiles (created_at DESC);

-- 2.2 用户角色表 (user_roles) —— 禁止普通用户修改
CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.3 3000 词词库表 (words)
CREATE TABLE IF NOT EXISTS public.words (
  id INTEGER PRIMARY KEY CHECK (id >= 1),
  word TEXT NOT NULL,
  word_lower TEXT GENERATED ALWAYS AS (lower(word)) STORED,
  phonetic TEXT NOT NULL,
  chinese_pronunciation TEXT NOT NULL,
  meanings TEXT NOT NULL,
  accepted_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  spelling_variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  part_of_speech TEXT,
  frequency_2021 INTEGER NOT NULL DEFAULT 0 CHECK (frequency_2021 >= 0),
  frequency_2022 INTEGER NOT NULL DEFAULT 0 CHECK (frequency_2022 >= 0),
  frequency_2023 INTEGER NOT NULL DEFAULT 0 CHECK (frequency_2023 >= 0),
  frequency_2024 INTEGER NOT NULL DEFAULT 0 CHECK (frequency_2024 >= 0),
  frequency_2025 INTEGER NOT NULL DEFAULT 0 CHECK (frequency_2025 >= 0),
  total_frequency INTEGER NOT NULL DEFAULT 0 CHECK (total_frequency >= 0),
  year_count INTEGER NOT NULL DEFAULT 0 CHECK (year_count >= 0 AND year_count <= 5),
  original_level TEXT NOT NULL CHECK (original_level IN ('A', 'B', 'C', 'G')),
  original_group TEXT NOT NULL,
  group_number INTEGER NOT NULL CHECK (group_number >= 1 AND group_number <= 120),
  group_title TEXT NOT NULL DEFAULT '',
  single_choice_frequency INTEGER NOT NULL DEFAULT 0 CHECK (single_choice_frequency >= 0),
  reading_frequency INTEGER NOT NULL DEFAULT 0 CHECK (reading_frequency >= 0),
  cloze_frequency INTEGER NOT NULL DEFAULT 0 CHECK (cloze_frequency >= 0),
  word_forms JSONB NOT NULL DEFAULT '{}'::jsonb,
  example_sentence TEXT,
  example_translation TEXT,
  usage_note TEXT,
  phrases JSONB NOT NULL DEFAULT '[]'::jsonb,
  audio_url TEXT,
  data_source JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT words_word_lower_unique UNIQUE (word_lower),
  CONSTRAINT words_total_freq_match CHECK (
    total_frequency = frequency_2021 + frequency_2022 + frequency_2023 + frequency_2024 + frequency_2025
  ),
  CONSTRAINT words_section_freq_match CHECK (
    total_frequency = single_choice_frequency + reading_frequency + cloze_frequency
  )
);

CREATE INDEX IF NOT EXISTS idx_words_total_freq ON public.words (total_frequency DESC, year_count DESC, word ASC);
CREATE INDEX IF NOT EXISTS idx_words_level ON public.words (original_level, group_number);
CREATE INDEX IF NOT EXISTS idx_words_year_count ON public.words (year_count DESC, total_frequency DESC);

-- 2.4 练习会话表 (practice_sessions)
CREATE TABLE IF NOT EXISTS public.practice_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '自定义练习',
  mode TEXT NOT NULL CHECK (mode IN ('zh2en', 'en2zh', 'mixed', 'listen', 'flashcard')),
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  planned_count INTEGER NOT NULL CHECK (planned_count >= 1),
  completed_count INTEGER NOT NULL DEFAULT 0 CHECK (completed_count >= 0),
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  unfamiliar_count INTEGER NOT NULL DEFAULT 0 CHECK (unfamiliar_count >= 0),
  hinted_count INTEGER NOT NULL DEFAULT 0 CHECK (hinted_count >= 0),
  accuracy NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (accuracy >= 0 AND accuracy <= 100),
  active_duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (active_duration_seconds >= 0),
  current_index INTEGER NOT NULL DEFAULT 0 CHECK (current_index >= 0),
  max_streak INTEGER NOT NULL DEFAULT 0 CHECK (max_streak >= 0),
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'paused', 'completed', 'abandoned')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_started ON public.practice_sessions (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_status ON public.practice_sessions (user_id, status);

-- 2.5 练习题目明细表 (practice_items)
CREATE TABLE IF NOT EXISTS public.practice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.practice_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  word_id INTEGER NOT NULL REFERENCES public.words(id) ON DELETE RESTRICT,
  question_order INTEGER NOT NULL CHECK (question_order >= 1),
  question_type TEXT NOT NULL CHECK (question_type IN ('zh2en', 'en2zh', 'listen', 'flashcard')),
  prompt_snapshot TEXT NOT NULL DEFAULT '',
  user_answer TEXT,
  correct_answer_snapshot TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT 'pending' CHECK (result IN ('pending', 'correct', 'hinted_correct', 'wrong', 'unfamiliar')),
  error_type TEXT,
  used_hint BOOLEAN NOT NULL DEFAULT FALSE,
  hint_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_unfamiliar BOOLEAN NOT NULL DEFAULT FALSE,
  manual_review_approved BOOLEAN NOT NULL DEFAULT FALSE,
  manual_review_note TEXT,
  manual_reviewed_at TIMESTAMPTZ,
  retry_correct_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_correct_count >= 0),
  response_time_ms INTEGER CHECK (response_time_ms IS NULL OR response_time_ms >= 0),
  answered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT practice_items_session_order_unique UNIQUE (session_id, question_order),
  CONSTRAINT practice_items_session_word_unique UNIQUE (session_id, word_id)
);

CREATE INDEX IF NOT EXISTS idx_practice_items_session ON public.practice_items (session_id, question_order);
CREATE INDEX IF NOT EXISTS idx_practice_items_user_word ON public.practice_items (user_id, word_id, answered_at DESC);
CREATE INDEX IF NOT EXISTS idx_practice_items_user_answered ON public.practice_items (user_id, answered_at DESC);

-- 2.6 用户单词累计统计与间隔复习表 (user_word_stats)
CREATE TABLE IF NOT EXISTS public.user_word_stats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  word_id INTEGER NOT NULL REFERENCES public.words(id) ON DELETE RESTRICT,
  total_attempts INTEGER NOT NULL DEFAULT 0 CHECK (total_attempts >= 0),
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  unfamiliar_count INTEGER NOT NULL DEFAULT 0 CHECK (unfamiliar_count >= 0),
  hinted_count INTEGER NOT NULL DEFAULT 0 CHECK (hinted_count >= 0),
  consecutive_correct INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_correct >= 0),
  mastery_level TEXT NOT NULL DEFAULT 'unlearned' CHECK (
    mastery_level IN ('unlearned', 'unfamiliar', 'learning', 'familiar', 'mastered')
  ),
  first_studied_at TIMESTAMPTZ,
  last_studied_at TIMESTAMPTZ,
  last_wrong_at TIMESTAMPTZ,
  last_unfamiliar_at TIMESTAMPTZ,
  next_review_at TIMESTAMPTZ,
  review_stage INTEGER NOT NULL DEFAULT 0 CHECK (review_stage >= 0 AND review_stage <= 6),
  is_unfamiliar BOOLEAN NOT NULL DEFAULT FALSE,
  in_wrong_book BOOLEAN NOT NULL DEFAULT FALSE,
  distinct_correct_dates TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  has_en2zh_correct BOOLEAN NOT NULL DEFAULT FALSE,
  has_zh2en_correct BOOLEAN NOT NULL DEFAULT FALSE,
  recent_results TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_word_stats_user_word_unique UNIQUE (user_id, word_id)
);

CREATE INDEX IF NOT EXISTS idx_uws_user_wrong ON public.user_word_stats (user_id, wrong_count DESC, last_wrong_at DESC);
CREATE INDEX IF NOT EXISTS idx_uws_user_unfamiliar ON public.user_word_stats (user_id, is_unfamiliar, unfamiliar_count DESC);
CREATE INDEX IF NOT EXISTS idx_uws_user_review ON public.user_word_stats (user_id, next_review_at ASC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_uws_user_mastery ON public.user_word_stats (user_id, mastery_level);
CREATE INDEX IF NOT EXISTS idx_uws_word_wrong ON public.user_word_stats (word_id, wrong_count DESC);

-- 2.7 收藏表 (favorites)
CREATE TABLE IF NOT EXISTS public.favorites (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  word_id INTEGER NOT NULL REFERENCES public.words(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, word_id)
);

CREATE INDEX IF NOT EXISTS idx_favorites_user_created ON public.favorites (user_id, created_at DESC);

-- 2.8 每日学习统计表 (daily_stats) —— stat_date 统一为北京时间日期 (Asia/Shanghai)
CREATE TABLE IF NOT EXISTS public.daily_stats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  studied_words_count INTEGER NOT NULL DEFAULT 0 CHECK (studied_words_count >= 0),
  attempts_count INTEGER NOT NULL DEFAULT 0 CHECK (attempts_count >= 0),
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  unfamiliar_count INTEGER NOT NULL DEFAULT 0 CHECK (unfamiliar_count >= 0),
  hinted_count INTEGER NOT NULL DEFAULT 0 CHECK (hinted_count >= 0),
  sessions_completed INTEGER NOT NULL DEFAULT 0 CHECK (sessions_completed >= 0),
  site_active_seconds INTEGER NOT NULL DEFAULT 0 CHECK (site_active_seconds >= 0),
  practice_active_seconds INTEGER NOT NULL DEFAULT 0 CHECK (practice_active_seconds >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT daily_stats_user_date_unique UNIQUE (user_id, stat_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_stats_user_date ON public.daily_stats (user_id, stat_date DESC);
CREATE INDEX IF NOT EXISTS idx_daily_stats_date ON public.daily_stats (stat_date DESC);

-- 2.9 每日学过的不重复单词去重表 (daily_studied_words)
CREATE TABLE IF NOT EXISTS public.daily_studied_words (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  word_id INTEGER NOT NULL REFERENCES public.words(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, stat_date, word_id)
);

-- 2.10 登录与设备日志表 (login_logs) —— IP 历史默认保留 30 天，与长期学习统计隔离
CREATE TABLE IF NOT EXISTS public.login_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ip_address TEXT,
  device_type TEXT NOT NULL DEFAULT '未知',
  os_name TEXT NOT NULL DEFAULT '未知',
  browser_name TEXT NOT NULL DEFAULT '未知',
  browser_version TEXT NOT NULL DEFAULT '',
  user_agent_raw TEXT,
  logged_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX IF NOT EXISTS idx_login_logs_user_time ON public.login_logs (user_id, logged_in_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_logs_expires ON public.login_logs (expires_at);

-- 2.11 活跃会话表 (activity_sessions) 与 30 秒去重时间桶 (activity_buckets)
CREATE TABLE IF NOT EXISTS public.activity_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_session_id TEXT NOT NULL,
  device_type TEXT NOT NULL DEFAULT '未知',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  site_seconds INTEGER NOT NULL DEFAULT 0 CHECK (site_seconds >= 0),
  practice_seconds INTEGER NOT NULL DEFAULT 0 CHECK (practice_seconds >= 0),
  is_practicing BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT activity_sessions_user_client_unique UNIQUE (user_id, client_session_id)
);

CREATE INDEX IF NOT EXISTS idx_activity_sessions_user_hb ON public.activity_sessions (user_id, last_heartbeat_at DESC);

-- 多标签页 / 多设备重叠时间去重桶（每 30 秒一桶）
CREATE TABLE IF NOT EXISTS public.activity_buckets (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bucket_epoch BIGINT NOT NULL,
  site_seconds INTEGER NOT NULL DEFAULT 0 CHECK (site_seconds >= 0 AND site_seconds <= 30),
  practice_seconds INTEGER NOT NULL DEFAULT 0 CHECK (practice_seconds >= 0 AND practice_seconds <= 30),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, bucket_epoch)
);

CREATE INDEX IF NOT EXISTS idx_activity_buckets_updated ON public.activity_buckets (updated_at);

-- 2.12 用户个人偏好设置表 (user_settings)
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  practice_preferences JSONB NOT NULL DEFAULT '{
    "mode": "zh2en",
    "scopes": ["high_freq"],
    "count": 25,
    "sortBy": "smart",
    "mixRatio": "70_30",
    "customMinFreq": 0,
    "customMaxFreq": 100,
    "autoPlayAudio": true,
    "showPhonetic": true,
    "showHomophonic": true,
    "showFrequency": true,
    "enableTimer": true,
    "autoNextOnCorrect": false,
    "retryWrongAtEnd": true,
    "prioritizeUnmastered": true
  }'::jsonb,
  audio_accent TEXT NOT NULL DEFAULT 'en-US' CHECK (audio_accent IN ('en-US', 'en-GB')),
  audio_rate NUMERIC(3, 2) NOT NULL DEFAULT 0.90 CHECK (audio_rate >= 0.50 AND audio_rate <= 1.50),
  auto_play_audio BOOLEAN NOT NULL DEFAULT TRUE,
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  mastery_rules JSONB NOT NULL DEFAULT '{
    "minDistinctDays": 3,
    "minRecentIndependent": 3,
    "requireBothDirections": true
  }'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2.13 管理员敏感操作审计日志 (admin_audit_logs)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON public.admin_audit_logs (created_at DESC);

-- 2.14 账户一次性恢复码表 (account_recovery) —— 仅存加盐哈希，使用后立即失效
CREATE TABLE IF NOT EXISTS public.account_recovery (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  code_salt TEXT NOT NULL,
  code_hint TEXT NOT NULL,
  used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_recovery_user ON public.account_recovery (user_id, created_at DESC);

-- ==============================================================================
-- 3. 通用触发器与辅助函数
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_words_updated_at ON public.words;
CREATE TRIGGER trg_words_updated_at
  BEFORE UPDATE ON public.words
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_practice_sessions_updated_at ON public.practice_sessions;
CREATE TRIGGER trg_practice_sessions_updated_at
  BEFORE UPDATE ON public.practice_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_word_stats_updated_at ON public.user_word_stats;
CREATE TRIGGER trg_user_word_stats_updated_at
  BEFORE UPDATE ON public.user_word_stats
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_user_settings_updated_at ON public.user_settings;
CREATE TRIGGER trg_user_settings_updated_at
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 管理员角色检查函数（供 RLS 与服务端调用）
CREATE OR REPLACE FUNCTION public.is_admin(check_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = check_user_id AND role = 'admin'
  );
$$;

-- ==============================================================================
-- 4. 核心事务函数：幂等答题提交 (submit_practice_answer)
-- 保证 practice_items、practice_sessions、user_word_stats、daily_stats 强一致
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.submit_practice_answer(
  p_user_id UUID,
  p_session_id UUID,
  p_item_id UUID,
  p_user_answer TEXT,
  p_result TEXT,
  p_used_hint BOOLEAN,
  p_hint_types JSONB,
  p_is_unfamiliar BOOLEAN,
  p_error_type TEXT,
  p_response_time_ms INTEGER,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.practice_items%ROWTYPE;
  v_session public.practice_sessions%ROWTYPE;
  v_stats public.user_word_stats%ROWTYPE;
  v_bj_date DATE;
  v_bj_date_str TEXT;
  v_new_completed INTEGER;
  v_new_correct INTEGER;
  v_new_wrong INTEGER;
  v_new_unfamiliar INTEGER;
  v_new_hinted INTEGER;
  v_new_accuracy NUMERIC(5, 2);
  v_new_streak INTEGER;
  v_new_max_streak INTEGER;
  v_next_stage INTEGER;
  v_next_review TIMESTAMPTZ;
  v_recent TEXT[];
  v_dates TEXT[];
  v_en2zh BOOLEAN;
  v_zh2en BOOLEAN;
  v_mastery TEXT;
  v_is_independent_correct BOOLEAN;
  v_is_new_word_today BOOLEAN := FALSE;
BEGIN
  IF p_result NOT IN ('correct', 'hinted_correct', 'wrong', 'unfamiliar') THEN
    RAISE EXCEPTION 'Invalid answer result: %', p_result;
  END IF;

  -- 行级锁确保同一题的并发/双击提交严格串行化
  SELECT * INTO v_item
  FROM public.practice_items
  WHERE id = p_item_id AND session_id = p_session_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practice item not found or unauthorized';
  END IF;

  SELECT * INTO v_session
  FROM public.practice_sessions
  WHERE id = p_session_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Practice session not found or unauthorized';
  END IF;

  -- 幂等保护：如果本题已提交，不重复计分、不覆盖首次结果
  IF v_item.result <> 'pending' THEN
    RETURN jsonb_build_object(
      'already_submitted', TRUE,
      'item_id', v_item.id,
      'result', v_item.result,
      'session_completed_count', v_session.completed_count,
      'session_accuracy', v_session.accuracy
    );
  END IF;

  v_bj_date := (p_now AT TIME ZONE 'Asia/Shanghai')::DATE;
  v_bj_date_str := to_char(v_bj_date, 'YYYY-MM-DD');
  v_is_independent_correct := (p_result = 'correct' AND NOT p_used_hint AND NOT p_is_unfamiliar);

  -- 1. 更新当前题目首次作答记录
  UPDATE public.practice_items
  SET
    user_answer = p_user_answer,
    result = p_result,
    used_hint = p_used_hint,
    hint_types = COALESCE(p_hint_types, '[]'::jsonb),
    is_unfamiliar = p_is_unfamiliar,
    error_type = p_error_type,
    response_time_ms = p_response_time_ms,
    answered_at = p_now
  WHERE id = v_item.id;

  -- 2. 更新本轮练习统计（独立答对率 = 未使用提示且首次答对 / 已完成题目总数）
  v_new_completed := v_session.completed_count + 1;
  v_new_correct := v_session.correct_count + CASE WHEN v_is_independent_correct THEN 1 ELSE 0 END;
  v_new_wrong := v_session.wrong_count + CASE WHEN p_result = 'wrong' THEN 1 ELSE 0 END;
  v_new_unfamiliar := v_session.unfamiliar_count + CASE WHEN p_result = 'unfamiliar' THEN 1 ELSE 0 END;
  v_new_hinted := v_session.hinted_count + CASE WHEN p_result = 'hinted_correct' THEN 1 ELSE 0 END;
  v_new_accuracy := ROUND((v_new_correct::NUMERIC / GREATEST(v_new_completed, 1)::NUMERIC) * 100.0, 2);

  IF v_is_independent_correct THEN
    v_new_streak := v_session.current_streak + 1;
  ELSE
    v_new_streak := 0;
  END IF;
  v_new_max_streak := GREATEST(v_session.max_streak, v_new_streak);

  UPDATE public.practice_sessions
  SET
    completed_count = v_new_completed,
    correct_count = v_new_correct,
    wrong_count = v_new_wrong,
    unfamiliar_count = v_new_unfamiliar,
    hinted_count = v_new_hinted,
    accuracy = v_new_accuracy,
    current_streak = v_new_streak,
    max_streak = v_new_max_streak,
    current_index = LEAST(v_item.question_order, v_session.planned_count)
  WHERE id = v_session.id;

  -- 3. 原子更新 user_word_stats（历史错误与不熟永不清空！）
  INSERT INTO public.user_word_stats (user_id, word_id, first_studied_at, last_studied_at)
  VALUES (p_user_id, v_item.word_id, p_now, p_now)
  ON CONFLICT (user_id, word_id) DO NOTHING;

  SELECT * INTO v_stats
  FROM public.user_word_stats
  WHERE user_id = p_user_id AND word_id = v_item.word_id
  FOR UPDATE;

  -- 更新最近 3 次有效测试结果队列
  v_recent := array_append(COALESCE(v_stats.recent_results, ARRAY[]::TEXT[]), p_result);
  IF array_length(v_recent, 1) > 3 THEN
    v_recent := v_recent[array_length(v_recent, 1) - 2 : array_length(v_recent, 1)];
  END IF;

  v_dates := COALESCE(v_stats.distinct_correct_dates, ARRAY[]::TEXT[]);
  v_en2zh := v_stats.has_en2zh_correct;
  v_zh2en := v_stats.has_zh2en_correct;

  IF v_is_independent_correct THEN
    IF NOT (v_bj_date_str = ANY(v_dates)) THEN
      v_dates := array_append(v_dates, v_bj_date_str);
    END IF;
    IF v_item.question_type = 'en2zh' THEN
      v_en2zh := TRUE;
    ELSIF v_item.question_type IN ('zh2en', 'listen') THEN
      v_zh2en := TRUE;
    END IF;
    v_next_stage := LEAST(v_stats.review_stage + 1, 6);
  ELSIF p_result = 'hinted_correct' THEN
    v_next_stage := GREATEST(v_stats.review_stage, 1);
  ELSE
    -- 答错或点击不熟：缩短复习间隔
    v_next_stage := 1;
  END IF;

  -- 间隔重复计划：1->10分钟, 2->1天, 3->3天, 4->7天, 5->14天, 6->30天
  v_next_review := CASE v_next_stage
    WHEN 1 THEN p_now + INTERVAL '10 minutes'
    WHEN 2 THEN p_now + INTERVAL '1 day'
    WHEN 3 THEN p_now + INTERVAL '3 days'
    WHEN 4 THEN p_now + INTERVAL '7 days'
    WHEN 5 THEN p_now + INTERVAL '14 days'
    ELSE p_now + INTERVAL '30 days'
  END;

  -- 掌握程度判定：
  -- mastered: 至少 3 个不同日期独立答对 + 最近 3 次均独立答对 + 同时完成过英译中与中译英
  -- familiar: 最近 2 次独立答对 或 连续独立答对 >= 2
  -- unfamiliar: 本次点击不熟
  -- learning: 其余已学状态
  IF p_result = 'unfamiliar' THEN
    v_mastery := 'unfamiliar';
  ELSIF array_length(v_dates, 1) >= 3
    AND array_length(v_recent, 1) = 3
    AND v_recent[1] = 'correct' AND v_recent[2] = 'correct' AND v_recent[3] = 'correct'
    AND v_en2zh AND v_zh2en
  THEN
    v_mastery := 'mastered';
  ELSIF v_is_independent_correct AND (v_stats.consecutive_correct + 1) >= 2 THEN
    v_mastery := 'familiar';
  ELSE
    v_mastery := 'learning';
  END IF;

  UPDATE public.user_word_stats
  SET
    total_attempts = v_stats.total_attempts + 1,
    correct_count = v_stats.correct_count + CASE WHEN v_is_independent_correct THEN 1 ELSE 0 END,
    wrong_count = v_stats.wrong_count + CASE WHEN p_result = 'wrong' THEN 1 ELSE 0 END,
    unfamiliar_count = v_stats.unfamiliar_count + CASE WHEN p_result = 'unfamiliar' THEN 1 ELSE 0 END,
    hinted_count = v_stats.hinted_count + CASE WHEN p_result = 'hinted_correct' THEN 1 ELSE 0 END,
    consecutive_correct = CASE WHEN v_is_independent_correct THEN v_stats.consecutive_correct + 1 ELSE 0 END,
    mastery_level = v_mastery,
    first_studied_at = COALESCE(v_stats.first_studied_at, p_now),
    last_studied_at = p_now,
    last_wrong_at = CASE WHEN p_result = 'wrong' THEN p_now ELSE v_stats.last_wrong_at END,
    last_unfamiliar_at = CASE WHEN p_result = 'unfamiliar' THEN p_now ELSE v_stats.last_unfamiliar_at END,
    next_review_at = v_next_review,
    review_stage = v_next_stage,
    is_unfamiliar = CASE
      WHEN p_result = 'unfamiliar' THEN TRUE
      WHEN v_mastery = 'mastered' THEN FALSE
      ELSE v_stats.is_unfamiliar
    END,
    in_wrong_book = CASE
      WHEN p_result = 'wrong' THEN TRUE
      ELSE v_stats.in_wrong_book
    END,
    distinct_correct_dates = v_dates,
    has_en2zh_correct = v_en2zh,
    has_zh2en_correct = v_zh2en,
    recent_results = v_recent
  WHERE id = v_stats.id;

  -- 4. 更新每日统计 (daily_stats) 与当日不重复学习单词数
  INSERT INTO public.daily_studied_words (user_id, stat_date, word_id)
  VALUES (p_user_id, v_bj_date, v_item.word_id)
  ON CONFLICT (user_id, stat_date, word_id) DO NOTHING;

  GET DIAGNOSTICS v_is_new_word_today = ROW_COUNT;

  INSERT INTO public.daily_stats (
    user_id, stat_date, studied_words_count, attempts_count,
    correct_count, wrong_count, unfamiliar_count, hinted_count
  )
  VALUES (
    p_user_id,
    v_bj_date,
    CASE WHEN v_is_new_word_today THEN 1 ELSE 0 END,
    1,
    CASE WHEN v_is_independent_correct THEN 1 ELSE 0 END,
    CASE WHEN p_result = 'wrong' THEN 1 ELSE 0 END,
    CASE WHEN p_result = 'unfamiliar' THEN 1 ELSE 0 END,
    CASE WHEN p_result = 'hinted_correct' THEN 1 ELSE 0 END
  )
  ON CONFLICT (user_id, stat_date) DO UPDATE SET
    studied_words_count = public.daily_stats.studied_words_count + CASE WHEN v_is_new_word_today THEN 1 ELSE 0 END,
    attempts_count = public.daily_stats.attempts_count + 1,
    correct_count = public.daily_stats.correct_count + CASE WHEN v_is_independent_correct THEN 1 ELSE 0 END,
    wrong_count = public.daily_stats.wrong_count + CASE WHEN p_result = 'wrong' THEN 1 ELSE 0 END,
    unfamiliar_count = public.daily_stats.unfamiliar_count + CASE WHEN p_result = 'unfamiliar' THEN 1 ELSE 0 END,
    hinted_count = public.daily_stats.hinted_count + CASE WHEN p_result = 'hinted_correct' THEN 1 ELSE 0 END,
    updated_at = NOW();

  -- 更新最后活跃时间
  UPDATE public.profiles SET last_active_at = p_now WHERE id = p_user_id;

  RETURN jsonb_build_object(
    'already_submitted', FALSE,
    'item_id', v_item.id,
    'word_id', v_item.word_id,
    'result', p_result,
    'mastery_level', v_mastery,
    'next_review_at', v_next_review,
    'session_completed_count', v_new_completed,
    'session_correct_count', v_new_correct,
    'session_wrong_count', v_new_wrong,
    'session_unfamiliar_count', v_new_unfamiliar,
    'session_hinted_count', v_new_hinted,
    'session_accuracy', v_new_accuracy
  );
END;
$$;

-- ==============================================================================
-- 5. 心跳与有效时长防重复累计函数 (record_activity_heartbeat)
-- 解决多标签页、多设备同时打开导致的重叠时间重复累计，并对异常增量限幅
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.record_activity_heartbeat(
  p_user_id UUID,
  p_client_session_id TEXT,
  p_delta_seconds INTEGER,
  p_is_practicing BOOLEAN,
  p_practice_session_id UUID DEFAULT NULL,
  p_device_type TEXT DEFAULT '未知',
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clamped INTEGER;
  v_bucket BIGINT;
  v_prev_site INTEGER := 0;
  v_prev_prac INTEGER := 0;
  v_new_site INTEGER;
  v_new_prac INTEGER;
  v_add_site INTEGER;
  v_add_prac INTEGER;
  v_bj_date DATE;
BEGIN
  -- 服务端限幅：单次 30 秒心跳有效增量最多 30 秒
  v_clamped := LEAST(GREATEST(COALESCE(p_delta_seconds, 0), 0), 30);
  v_bucket := FLOOR(EXTRACT(EPOCH FROM p_now) / 30.0)::BIGINT;
  v_bj_date := (p_now AT TIME ZONE 'Asia/Shanghai')::DATE;

  -- 获取并锁定当前 30 秒时间桶
  INSERT INTO public.activity_buckets (user_id, bucket_epoch, site_seconds, practice_seconds)
  VALUES (p_user_id, v_bucket, 0, 0)
  ON CONFLICT (user_id, bucket_epoch) DO NOTHING;

  SELECT site_seconds, practice_seconds INTO v_prev_site, v_prev_prac
  FROM public.activity_buckets
  WHERE user_id = p_user_id AND bucket_epoch = v_bucket
  FOR UPDATE;

  -- 同一个 30 秒桶内，无论多少标签页/设备上报，总累计不超过 30 秒
  v_new_site := LEAST(30, GREATEST(v_prev_site, v_clamped));
  v_new_prac := CASE
    WHEN p_is_practicing THEN LEAST(30, GREATEST(v_prev_prac, v_clamped))
    ELSE v_prev_prac
  END;

  v_add_site := GREATEST(v_new_site - v_prev_site, 0);
  v_add_prac := GREATEST(v_new_prac - v_prev_prac, 0);

  UPDATE public.activity_buckets
  SET
    site_seconds = v_new_site,
    practice_seconds = v_new_prac,
    updated_at = p_now
  WHERE user_id = p_user_id AND bucket_epoch = v_bucket;

  -- 更新会话表
  INSERT INTO public.activity_sessions (
    user_id, client_session_id, device_type, started_at, last_heartbeat_at,
    site_seconds, practice_seconds, is_practicing
  )
  VALUES (
    p_user_id, p_client_session_id, COALESCE(p_device_type, '未知'), p_now, p_now,
    v_add_site, v_add_prac, p_is_practicing
  )
  ON CONFLICT (user_id, client_session_id) DO UPDATE SET
    last_heartbeat_at = p_now,
    site_seconds = public.activity_sessions.site_seconds + v_add_site,
    practice_seconds = public.activity_sessions.practice_seconds + v_add_prac,
    is_practicing = p_is_practicing,
    device_type = COALESCE(p_device_type, public.activity_sessions.device_type);

  -- 更新用户累计时长与最后活跃时间
  UPDATE public.profiles
  SET
    last_active_at = p_now,
    total_site_seconds = total_site_seconds + v_add_site,
    total_practice_seconds = total_practice_seconds + v_add_prac
  WHERE id = p_user_id;

  -- 更新每日统计
  INSERT INTO public.daily_stats (user_id, stat_date, site_active_seconds, practice_active_seconds)
  VALUES (p_user_id, v_bj_date, v_add_site, v_add_prac)
  ON CONFLICT (user_id, stat_date) DO UPDATE SET
    site_active_seconds = public.daily_stats.site_active_seconds + v_add_site,
    practice_active_seconds = public.daily_stats.practice_active_seconds + v_add_prac,
    updated_at = p_now;

  -- 如正在进行某轮练习，同步累计该轮练习有效耗时
  IF p_is_practicing AND p_practice_session_id IS NOT NULL AND v_add_prac > 0 THEN
    UPDATE public.practice_sessions
    SET active_duration_seconds = active_duration_seconds + v_add_prac
    WHERE id = p_practice_session_id AND user_id = p_user_id AND status = 'in_progress';
  END IF;

  RETURN jsonb_build_object(
    'added_site_seconds', v_add_site,
    'added_practice_seconds', v_add_prac,
    'bucket_epoch', v_bucket
  );
END;
$$;

-- ==============================================================================
-- 6. 过期登录 IP 自动清理函数 (cleanup_expired_login_ips)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.cleanup_expired_login_ips()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  DELETE FROM public.login_logs WHERE expires_at < NOW();
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  -- 同时清理超过 3 天的去重时间桶（长期数据已沉淀在 profiles 和 daily_stats）
  DELETE FROM public.activity_buckets WHERE updated_at < NOW() - INTERVAL '3 days';
  RETURN v_deleted;
END;
$$;

-- 限制 SECURITY DEFINER 内部业务函数仅限服务端调用（防止客户端绕过 API 刷统计）
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.submit_practice_answer(UUID, UUID, UUID, TEXT, TEXT, BOOLEAN, JSONB, BOOLEAN, TEXT, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION public.record_activity_heartbeat(UUID, TEXT, INTEGER, BOOLEAN, UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION public.cleanup_expired_login_ips() FROM PUBLIC, anon, authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.submit_practice_answer(UUID, UUID, UUID, TEXT, TEXT, BOOLEAN, JSONB, BOOLEAN, TEXT, INTEGER, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.record_activity_heartbeat(UUID, TEXT, INTEGER, BOOLEAN, UUID, TEXT, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.cleanup_expired_login_ips() TO service_role;
  END IF;
END;
$$;

-- ==============================================================================
-- 7. Row Level Security (RLS) 安全策略
-- ==============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.words ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_word_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_studied_words ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_recovery ENABLE ROW LEVEL SECURITY;

-- words: 所有用户只读；写入仅限服务端 secret key
DROP POLICY IF EXISTS "words_read_all" ON public.words;
CREATE POLICY "words_read_all" ON public.words
  FOR SELECT USING (TRUE);

-- profiles: 用户可读自己的资料；管理员可读全部；写入经服务端校验防止篡改统计字段
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING ((SELECT auth.uid()) = id OR public.is_admin((SELECT auth.uid())));

-- user_roles: 仅允许读取自己的角色或管理员读取；绝对禁止普通用户 INSERT/UPDATE/DELETE
DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin" ON public.user_roles
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

-- practice_sessions: 用户隔离 + 管理员只读统计
DROP POLICY IF EXISTS "practice_sessions_select_own_or_admin" ON public.practice_sessions;
CREATE POLICY "practice_sessions_select_own_or_admin" ON public.practice_sessions
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS "practice_sessions_insert_own" ON public.practice_sessions;
CREATE POLICY "practice_sessions_insert_own" ON public.practice_sessions
  FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "practice_sessions_update_own" ON public.practice_sessions;
CREATE POLICY "practice_sessions_update_own" ON public.practice_sessions
  FOR UPDATE USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

-- practice_items: 用户隔离 + 管理员只读
DROP POLICY IF EXISTS "practice_items_select_own_or_admin" ON public.practice_items;
CREATE POLICY "practice_items_select_own_or_admin" ON public.practice_items
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS "practice_items_insert_own" ON public.practice_items;
CREATE POLICY "practice_items_insert_own" ON public.practice_items
  FOR INSERT WITH CHECK ((SELECT auth.uid()) = user_id);

-- user_word_stats: 用户只读自己（所有累计更新走服务端/RPC，防止客户端篡改历史错误！）
DROP POLICY IF EXISTS "uws_select_own_or_admin" ON public.user_word_stats;
CREATE POLICY "uws_select_own_or_admin" ON public.user_word_stats
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

-- favorites: 用户增删查自己
DROP POLICY IF EXISTS "favorites_all_own" ON public.favorites;
CREATE POLICY "favorites_all_own" ON public.favorites
  FOR ALL USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

-- daily_stats: 用户只读自己，管理员只读全部（统计更新走服务端/RPC）
DROP POLICY IF EXISTS "daily_stats_select_own_or_admin" ON public.daily_stats;
CREATE POLICY "daily_stats_select_own_or_admin" ON public.daily_stats
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

-- daily_studied_words: 用户只读自己
DROP POLICY IF EXISTS "daily_studied_words_select_own" ON public.daily_studied_words;
CREATE POLICY "daily_studied_words_select_own" ON public.daily_studied_words
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

-- login_logs: 普通用户仅可读自己（脱敏展示由应用层控制），管理员可读全部；写入仅服务端
DROP POLICY IF EXISTS "login_logs_select_own_or_admin" ON public.login_logs;
CREATE POLICY "login_logs_select_own_or_admin" ON public.login_logs
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

-- activity_sessions & activity_buckets: 用户只读自己，管理员只读
DROP POLICY IF EXISTS "activity_sessions_select_own_or_admin" ON public.activity_sessions;
CREATE POLICY "activity_sessions_select_own_or_admin" ON public.activity_sessions
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR public.is_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS "activity_buckets_select_own" ON public.activity_buckets;
CREATE POLICY "activity_buckets_select_own" ON public.activity_buckets
  FOR SELECT USING ((SELECT auth.uid()) = user_id);

-- user_settings: 用户读写自己
DROP POLICY IF EXISTS "user_settings_all_own" ON public.user_settings;
CREATE POLICY "user_settings_all_own" ON public.user_settings
  FOR ALL USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

-- admin_audit_logs: 仅管理员可读，写入仅服务端
DROP POLICY IF EXISTS "admin_audit_logs_admin_only" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_admin_only" ON public.admin_audit_logs
  FOR SELECT USING (public.is_admin((SELECT auth.uid())));

-- account_recovery: 禁止前端直接读取哈希，全部通过服务端 API 校验
DROP POLICY IF EXISTS "account_recovery_deny_client" ON public.account_recovery;
CREATE POLICY "account_recovery_deny_client" ON public.account_recovery
  FOR SELECT USING (FALSE);
