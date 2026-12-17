-- Move internal RLS admin helper out of exposed `public` schema into `private` schema
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT USAGE ON SCHEMA private TO authenticated, service_role;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = (SELECT auth.uid()) AND role = 'admin'
  );
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION private.is_current_user_admin() FROM PUBLIC, anon;
    GRANT EXECUTE ON FUNCTION private.is_current_user_admin() TO authenticated, service_role;
  END IF;
END;
$$;

DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING ((SELECT auth.uid()) = id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin" ON public.user_roles
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "practice_sessions_select_own_or_admin" ON public.practice_sessions;
CREATE POLICY "practice_sessions_select_own_or_admin" ON public.practice_sessions
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "practice_items_select_own_or_admin" ON public.practice_items;
CREATE POLICY "practice_items_select_own_or_admin" ON public.practice_items
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "uws_select_own_or_admin" ON public.user_word_stats;
CREATE POLICY "uws_select_own_or_admin" ON public.user_word_stats
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "daily_stats_select_own_or_admin" ON public.daily_stats;
CREATE POLICY "daily_stats_select_own_or_admin" ON public.daily_stats
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "daily_studied_words_select_own" ON public.daily_studied_words;
CREATE POLICY "daily_studied_words_select_own" ON public.daily_studied_words
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "login_logs_select_own_or_admin" ON public.login_logs;
CREATE POLICY "login_logs_select_own_or_admin" ON public.login_logs
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "activity_sessions_select_own_or_admin" ON public.activity_sessions;
CREATE POLICY "activity_sessions_select_own_or_admin" ON public.activity_sessions
  FOR SELECT USING ((SELECT auth.uid()) = user_id OR private.is_current_user_admin());

DROP POLICY IF EXISTS "admin_audit_logs_admin_only" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_admin_only" ON public.admin_audit_logs
  FOR SELECT USING (private.is_current_user_admin());

DROP FUNCTION IF EXISTS public.is_admin(UUID);
