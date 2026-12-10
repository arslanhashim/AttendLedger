-- ============================================================================
-- SMART CLASSROOM ATTENDANCE MANAGEMENT SYSTEM
-- Migration 001: Complete Schema, Constraints, Functions, Triggers & RLS
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
  roll_number TEXT UNIQUE,
  registration_number TEXT UNIQUE,
  department TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.classes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  class_name TEXT NOT NULL CHECK (char_length(trim(class_name)) >= 2),
  subject_name TEXT NOT NULL CHECK (char_length(trim(subject_name)) >= 2),
  class_code TEXT NOT NULL CHECK (char_length(trim(class_code)) >= 2),
  semester TEXT NOT NULL,
  academic_year TEXT NOT NULL,
  section TEXT NOT NULL,
  description TEXT DEFAULT '',
  attendance_threshold NUMERIC(5,2) NOT NULL DEFAULT 75.00 CHECK (attendance_threshold >= 0 AND attendance_threshold <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_teacher_class_offering UNIQUE (teacher_id, class_code, semester, academic_year, section)
);

CREATE TABLE IF NOT EXISTS public.enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  enrollment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dropped', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_class_student_enrollment UNIQUE (class_id, student_id)
);

CREATE TABLE IF NOT EXISTS public.student_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  invited_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT,
  roll_number TEXT NOT NULL,
  registration_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'claimed', 'revoked')),
  claimed_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_invitation_class_roll UNIQUE (class_id, roll_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invitation_class_email_nonnull
  ON public.student_invitations (class_id, LOWER(email))
  WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.class_monitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce one active monitor per class
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_monitor_per_class
  ON public.class_monitors(class_id)
  WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS public.attendance_delegations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  monitor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delegation_type TEXT NOT NULL DEFAULT 'scheduled' CHECK (delegation_type IN ('single_session', 'scheduled')),
  target_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_delegation_window CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS public.attendance_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  teacher_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  marked_by UUID NOT NULL REFERENCES public.profiles(id),
  marked_by_role TEXT NOT NULL CHECK (marked_by_role IN ('teacher', 'monitor')),
  status TEXT NOT NULL DEFAULT 'finalized' CHECK (status IN ('pending_review', 'approved', 'flagged', 'finalized')),
  notes TEXT,
  client_sync_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_class_attendance_date UNIQUE (class_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS public.attendance_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
  class_id UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late', 'excused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_session_student_record UNIQUE (session_id, student_id)
);

CREATE TABLE IF NOT EXISTS public.attendance_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_record_id UUID NOT NULL REFERENCES public.attendance_records(id) ON DELETE CASCADE,
  changed_by UUID NOT NULL REFERENCES public.profiles(id),
  old_status TEXT,
  new_status TEXT NOT NULL CHECK (new_status IN ('present', 'absent', 'late', 'excused')),
  reason TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info' CHECK (type IN ('info', 'success', 'warning', 'alert')),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES FOR QUERY PERFORMANCE
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_classes_teacher ON public.classes(teacher_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_class ON public.enrollments(class_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON public.enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_invitations_email_lower ON public.student_invitations(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_monitors_student ON public.class_monitors(student_id);
CREATE INDEX IF NOT EXISTS idx_delegations_monitor_active ON public.attendance_delegations(monitor_id, class_id, is_active);
CREATE INDEX IF NOT EXISTS idx_sessions_class_date ON public.attendance_sessions(class_id, attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_records_session ON public.attendance_records(session_id);
CREATE INDEX IF NOT EXISTS idx_records_student_class ON public.attendance_records(student_id, class_id);
CREATE INDEX IF NOT EXISTS idx_audit_record ON public.attendance_audit_logs(attendance_record_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. HELPER FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_classes_updated_at
  BEFORE UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_class_monitors_updated_at
  BEFORE UPDATE ON public.class_monitors
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_attendance_sessions_updated_at
  BEFORE UPDATE ON public.attendance_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TRIGGER trg_attendance_records_updated_at
  BEFORE UPDATE ON public.attendance_records
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Prevent users from escalating or changing their own role
CREATE OR REPLACE FUNCTION public.prevent_role_self_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF current_setting('request.jwt.claim.role', true) IS DISTINCT FROM 'service_role' THEN
      RAISE EXCEPTION 'Role modification is prohibited';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_prevent_role_self_change
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_self_change();

-- Automatically create profile on Supabase Auth signup & claim pending student invitations
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
  v_full_name TEXT;
  v_roll_number TEXT;
  v_reg_number TEXT;
  v_department TEXT;
  v_inv RECORD;
BEGIN
  v_role := COALESCE(NEW.raw_user_meta_data->>'role', 'student');
  IF v_role NOT IN ('teacher', 'student') THEN
    v_role := 'student';
  END IF;

  v_full_name := COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), split_part(NEW.email, '@', 1));
  v_roll_number := NULLIF(trim(NEW.raw_user_meta_data->>'roll_number'), '');
  v_reg_number := NULLIF(trim(NEW.raw_user_meta_data->>'registration_number'), '');
  v_department := NULLIF(trim(NEW.raw_user_meta_data->>'department'), '');

  -- If an invitation exists and user did not pass roll_number, inherit from invitation
  IF v_role = 'student' AND v_roll_number IS NULL THEN
    SELECT roll_number, COALESCE(v_reg_number, registration_number)
    INTO v_roll_number, v_reg_number
    FROM public.student_invitations
    WHERE email IS NOT NULL
      AND LOWER(email) = LOWER(NEW.email)
      AND status = 'pending'
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  INSERT INTO public.profiles (id, full_name, email, role, roll_number, registration_number, department)
  VALUES (NEW.id, v_full_name, LOWER(NEW.email), v_role, v_roll_number, v_reg_number, v_department)
  ON CONFLICT (id) DO NOTHING;

  -- Claim any pending invitations matching email or roll_number
  IF v_role = 'student' THEN
    FOR v_inv IN
      SELECT i.id, i.class_id, c.class_name, c.subject_name
      FROM public.student_invitations i
      JOIN public.classes c ON c.id = i.class_id
      WHERE i.status = 'pending'
        AND (
          (i.email IS NOT NULL AND LOWER(i.email) = LOWER(NEW.email))
          OR (v_roll_number IS NOT NULL AND LOWER(i.roll_number) = LOWER(v_roll_number))
        )
    LOOP
      INSERT INTO public.enrollments (class_id, student_id, status)
      VALUES (v_inv.class_id, NEW.id, 'active')
      ON CONFLICT (class_id, student_id) DO NOTHING;

      UPDATE public.student_invitations
      SET status = 'claimed',
          claimed_user_id = NEW.id,
          claimed_at = NOW()
      WHERE id = v_inv.id;

      INSERT INTO public.notifications (user_id, title, message, type)
      VALUES (
        NEW.id,
        'New Class Enrollment',
        format('You have been enrolled in %s (%s).', v_inv.class_name, v_inv.subject_name),
        'info'
      );
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 4. SECURITY DEFINER AUTHORIZATION HELPERS FOR RLS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_teacher_of_class(p_class_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.classes
    WHERE id = p_class_id AND teacher_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_enrolled_in_class(p_class_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.enrollments
    WHERE class_id = p_class_id AND student_id = p_user_id AND status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_monitor_of_class(p_class_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.class_monitors
    WHERE class_id = p_class_id AND student_id = p_user_id AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.has_active_delegation(p_class_id UUID, p_user_id UUID, p_date DATE DEFAULT CURRENT_DATE)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.class_monitors cm
    JOIN public.attendance_delegations ad
      ON ad.class_id = cm.class_id
      AND ad.monitor_id = cm.student_id
    WHERE cm.class_id = p_class_id
      AND cm.student_id = p_user_id
      AND cm.is_active = TRUE
      AND ad.is_active = TRUE
      AND NOW() >= ad.start_time
      AND NOW() <= ad.end_time
      AND (
        ad.delegation_type = 'scheduled'
        OR (ad.delegation_type = 'single_session' AND (ad.target_date IS NULL OR ad.target_date = p_date))
      )
  );
$$;

-- Transactional Attendance Synchronization Function
-- Used by both backend API / RLS-safe operations to atomically upsert session + records + audit logs
CREATE OR REPLACE FUNCTION public.sync_attendance_session(
  p_class_id UUID,
  p_attendance_date DATE,
  p_actor_id UUID,
  p_records JSONB,
  p_notes TEXT DEFAULT NULL,
  p_client_sync_id TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_class RECORD;
  v_actor RECORD;
  v_is_teacher BOOLEAN;
  v_has_delegation BOOLEAN;
  v_session RECORD;
  v_session_id UUID;
  v_marked_role TEXT;
  v_session_status TEXT;
  v_item JSONB;
  v_student_id UUID;
  v_new_status TEXT;
  v_existing_rec RECORD;
BEGIN
  SELECT id, teacher_id, class_name, subject_name, attendance_threshold
  INTO v_class
  FROM public.classes
  WHERE id = p_class_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class not found';
  END IF;

  SELECT id, role, full_name INTO v_actor
  FROM public.profiles
  WHERE id = p_actor_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Actor profile not found';
  END IF;

  v_is_teacher := (v_class.teacher_id = p_actor_id AND v_actor.role = 'teacher');
  v_has_delegation := public.has_active_delegation(p_class_id, p_actor_id, p_attendance_date);

  IF NOT v_is_teacher AND NOT v_has_delegation THEN
    RAISE EXCEPTION 'Not authorized to mark attendance for this class at this time';
  END IF;

  v_marked_role := CASE WHEN v_is_teacher THEN 'teacher' ELSE 'monitor' END;
  v_session_status := CASE WHEN v_is_teacher THEN 'finalized' ELSE 'pending_review' END;

  SELECT * INTO v_session
  FROM public.attendance_sessions
  WHERE class_id = p_class_id AND attendance_date = p_attendance_date;

  IF FOUND THEN
    -- Monitor cannot overwrite teacher-created or finalized/approved sessions
    IF NOT v_is_teacher AND (v_session.marked_by_role = 'teacher' OR v_session.status IN ('finalized', 'approved')) THEN
      RAISE EXCEPTION 'Duplicate or finalized session: Teacher session already exists for this date';
    END IF;

    v_session_id := v_session.id;

    UPDATE public.attendance_sessions
    SET notes = COALESCE(p_notes, notes),
        client_sync_id = COALESCE(p_client_sync_id, client_sync_id),
        updated_at = NOW()
    WHERE id = v_session_id;
  ELSE
    INSERT INTO public.attendance_sessions (
      class_id, teacher_id, attendance_date, marked_by, marked_by_role, status, notes, client_sync_id
    )
    VALUES (
      p_class_id, v_class.teacher_id, p_attendance_date, p_actor_id, v_marked_role, v_session_status, p_notes, p_client_sync_id
    )
    RETURNING id INTO v_session_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_records)
  LOOP
    v_student_id := (v_item->>'student_id')::UUID;
    v_new_status := v_item->>'status';

    IF v_new_status NOT IN ('present', 'absent', 'late', 'excused') THEN
      RAISE EXCEPTION 'Invalid attendance status: %', v_new_status;
    END IF;

    -- Monitor cannot change their own attendance status
    IF NOT v_is_teacher AND v_student_id = p_actor_id THEN
      CONTINUE;
    END IF;

    -- Verify student is actively enrolled
    IF NOT public.is_enrolled_in_class(p_class_id, v_student_id) THEN
      CONTINUE;
    END IF;

    SELECT id, status INTO v_existing_rec
    FROM public.attendance_records
    WHERE session_id = v_session_id AND student_id = v_student_id;

    IF FOUND THEN
      IF v_existing_rec.status IS DISTINCT FROM v_new_status THEN
        UPDATE public.attendance_records
        SET status = v_new_status, updated_at = NOW()
        WHERE id = v_existing_rec.id;

        INSERT INTO public.attendance_audit_logs (attendance_record_id, changed_by, old_status, new_status, reason)
        VALUES (v_existing_rec.id, p_actor_id, v_existing_rec.status, v_new_status, CASE WHEN v_is_teacher THEN 'Session updated by teacher' ELSE 'Session updated by monitor' END);
      END IF;
    ELSE
      INSERT INTO public.attendance_records (session_id, class_id, student_id, status)
      VALUES (v_session_id, p_class_id, v_student_id, v_new_status)
      RETURNING id INTO v_existing_rec;

      INSERT INTO public.attendance_audit_logs (attendance_record_id, changed_by, old_status, new_status, reason)
      VALUES (v_existing_rec.id, p_actor_id, NULL, v_new_status, 'Initial attendance mark');
    END IF;
  END LOOP;

  -- Notify teacher if marked by monitor
  IF NOT v_is_teacher THEN
    INSERT INTO public.notifications (user_id, title, message, type)
    VALUES (
      v_class.teacher_id,
      'Monitor Marked Attendance',
      format('%s marked attendance for %s (%s) on %s. Review required.', v_actor.full_name, v_class.class_name, v_class.subject_name, to_char(p_attendance_date, 'YYYY-MM-DD')),
      'warning'
    );
  END IF;

  RETURN v_session_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_monitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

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

-- PROFILES
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Teachers can view student profiles"
  ON public.profiles FOR SELECT
  USING (
    public.is_teacher(auth.uid())
    AND role = 'student'
  );

CREATE POLICY "Students can view teachers of their enrolled classes"
  ON public.profiles FOR SELECT
  USING (
    role = 'teacher'
    AND EXISTS (
      SELECT 1 FROM public.classes c
      JOIN public.enrollments e ON e.class_id = c.id
      WHERE c.teacher_id = profiles.id AND e.student_id = auth.uid() AND e.status = 'active'
    )
  );

CREATE POLICY "Active monitors can view classmates in their assigned class"
  ON public.profiles FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.class_monitors cm
      JOIN public.enrollments e ON e.class_id = cm.class_id
      WHERE cm.student_id = auth.uid()
        AND cm.is_active = TRUE
        AND e.student_id = profiles.id
        AND e.status = 'active'
    )
  );

CREATE POLICY "Users can update own non-role profile fields"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- CLASSES
CREATE POLICY "Teachers can manage own classes"
  ON public.classes FOR ALL
  USING (teacher_id = auth.uid())
  WITH CHECK (teacher_id = auth.uid());

CREATE POLICY "Enrolled students can view their classes"
  ON public.classes FOR SELECT
  USING (public.is_enrolled_in_class(id, auth.uid()));

-- ENROLLMENTS
CREATE POLICY "Teachers can manage enrollments for their classes"
  ON public.enrollments FOR ALL
  USING (public.is_teacher_of_class(class_id, auth.uid()))
  WITH CHECK (public.is_teacher_of_class(class_id, auth.uid()));

CREATE POLICY "Students can view own enrollments"
  ON public.enrollments FOR SELECT
  USING (student_id = auth.uid());

CREATE POLICY "Active monitors can view enrollments of assigned class"
  ON public.enrollments FOR SELECT
  USING (public.is_active_monitor_of_class(class_id, auth.uid()));

-- STUDENT INVITATIONS
CREATE POLICY "Teachers can manage invitations for own classes"
  ON public.student_invitations FOR ALL
  USING (public.is_teacher_of_class(class_id, auth.uid()))
  WITH CHECK (public.is_teacher_of_class(class_id, auth.uid()));

CREATE POLICY "Students can view own email invitations"
  ON public.student_invitations FOR SELECT
  USING (LOWER(email) = LOWER(public.current_user_email()));

-- CLASS MONITORS
CREATE POLICY "Teachers can manage monitors for own classes"
  ON public.class_monitors FOR ALL
  USING (public.is_teacher_of_class(class_id, auth.uid()))
  WITH CHECK (public.is_teacher_of_class(class_id, auth.uid()));

CREATE POLICY "Students can view own monitor assignments"
  ON public.class_monitors FOR SELECT
  USING (student_id = auth.uid());

-- ATTENDANCE DELEGATIONS
CREATE POLICY "Teachers can manage delegations for own classes"
  ON public.attendance_delegations FOR ALL
  USING (public.is_teacher_of_class(class_id, auth.uid()))
  WITH CHECK (public.is_teacher_of_class(class_id, auth.uid()));

CREATE POLICY "Monitors can view own delegations"
  ON public.attendance_delegations FOR SELECT
  USING (monitor_id = auth.uid());

-- ATTENDANCE SESSIONS
CREATE POLICY "Teachers can manage sessions for own classes"
  ON public.attendance_sessions FOR ALL
  USING (public.is_teacher_of_class(class_id, auth.uid()))
  WITH CHECK (public.is_teacher_of_class(class_id, auth.uid()));

CREATE POLICY "Enrolled students can view sessions for enrolled classes"
  ON public.attendance_sessions FOR SELECT
  USING (public.is_enrolled_in_class(class_id, auth.uid()));

CREATE POLICY "Authorized monitors can create pending sessions"
  ON public.attendance_sessions FOR INSERT
  WITH CHECK (
    marked_by = auth.uid()
    AND marked_by_role = 'monitor'
    AND status = 'pending_review'
    AND public.has_active_delegation(class_id, auth.uid(), attendance_date)
  );

CREATE POLICY "Authorized monitors can update own non-finalized sessions"
  ON public.attendance_sessions FOR UPDATE
  USING (
    marked_by = auth.uid()
    AND marked_by_role = 'monitor'
    AND status = 'pending_review'
    AND public.has_active_delegation(class_id, auth.uid(), attendance_date)
  )
  WITH CHECK (
    marked_by = auth.uid()
    AND marked_by_role = 'monitor'
    AND status = 'pending_review'
  );

-- ATTENDANCE RECORDS
CREATE POLICY "Teachers can manage records for own classes"
  ON public.attendance_records FOR ALL
  USING (public.is_teacher_of_class(class_id, auth.uid()))
  WITH CHECK (public.is_teacher_of_class(class_id, auth.uid()));

CREATE POLICY "Students can view only own attendance records"
  ON public.attendance_records FOR SELECT
  USING (student_id = auth.uid());

CREATE POLICY "Authorized monitors can insert records for classmates"
  ON public.attendance_records FOR INSERT
  WITH CHECK (
    student_id <> auth.uid()
    AND public.is_enrolled_in_class(class_id, student_id)
    AND EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.class_id = attendance_records.class_id
        AND s.status = 'pending_review'
        AND s.marked_by = auth.uid()
        AND public.has_active_delegation(s.class_id, auth.uid(), s.attendance_date)
    )
  );

CREATE POLICY "Authorized monitors can update non-finalized classmate records"
  ON public.attendance_records FOR UPDATE
  USING (
    student_id <> auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = session_id
        AND s.status = 'pending_review'
        AND s.marked_by = auth.uid()
        AND public.has_active_delegation(s.class_id, auth.uid(), s.attendance_date)
    )
  )
  WITH CHECK (student_id <> auth.uid());

-- ATTENDANCE AUDIT LOGS
CREATE POLICY "Teachers can view audit logs for own classes"
  ON public.attendance_audit_logs FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_records ar
      JOIN public.classes c ON c.id = ar.class_id
      WHERE ar.id = attendance_record_id AND c.teacher_id = auth.uid()
    )
  );

CREATE POLICY "Teachers can insert audit logs for own classes"
  ON public.attendance_audit_logs FOR INSERT
  WITH CHECK (
    changed_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.attendance_records ar
      JOIN public.classes c ON c.id = ar.class_id
      WHERE ar.id = attendance_record_id AND c.teacher_id = auth.uid()
    )
  );

CREATE POLICY "Students can view audit logs for own records"
  ON public.attendance_audit_logs FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_records ar
      WHERE ar.id = attendance_record_id AND ar.student_id = auth.uid()
    )
  );

-- NOTIFICATIONS
CREATE POLICY "Users can view own notifications"
  ON public.notifications FOR SELECT
  USING (user_id = auth.uid());

CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 6. EXPLICIT ROLE GRANTS
-- ----------------------------------------------------------------------------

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

