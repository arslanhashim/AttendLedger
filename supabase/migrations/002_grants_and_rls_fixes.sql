-- ============================================================================
-- Migration 002: Schema Grants & Non-Recursive RLS Policy Fixes
-- Run this in Supabase SQL Editor if you see "permission denied for table profiles"
-- or if you created tables manually without running full triggers/functions/grants.
-- ============================================================================

-- 1. Ensure Supabase API roles have schema & table permissions
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO postgres, anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON TABLES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON SEQUENCES TO postgres, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT ALL ON ROUTINES TO postgres, anon, authenticated, service_role;

-- 2. Non-recursive SECURITY DEFINER helpers for profiles & invitations RLS
CREATE OR REPLACE FUNCTION public.is_teacher(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_user_id AND role = 'teacher'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_email()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT email FROM public.profiles WHERE id = auth.uid();
$$;

-- Replace self-referential policy on profiles to prevent RLS infinite recursion
DROP POLICY IF EXISTS "Teachers can view student profiles" ON public.profiles;
CREATE POLICY "Teachers can view student profiles"
  ON public.profiles FOR SELECT
  USING (
    public.is_teacher(auth.uid())
    AND role = 'student'
  );

DROP POLICY IF EXISTS "Students can view own email invitations" ON public.student_invitations;
CREATE POLICY "Students can view own email invitations"
  ON public.student_invitations FOR SELECT
  USING (LOWER(email) = LOWER(public.current_user_email()));

-- 3. Grant execute permissions on helper & sync RPC functions
GRANT EXECUTE ON FUNCTION public.is_teacher(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_user_email() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_teacher_of_class(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_enrolled_in_class(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_monitor_of_class(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_active_delegation(UUID, UUID, DATE) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sync_attendance_session(UUID, DATE, UUID, JSONB, TEXT, TEXT) TO authenticated, service_role;
