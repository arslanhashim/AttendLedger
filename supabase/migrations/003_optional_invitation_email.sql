-- ============================================================================
-- Migration 003: Allow Optional Email in Student Invitations & Claim by Roll No
-- Run this in Supabase SQL Editor if you already ran 001_initial_schema.sql
-- ============================================================================

ALTER TABLE public.student_invitations
  DROP CONSTRAINT IF EXISTS uq_invitation_class_email;

ALTER TABLE public.student_invitations
  ALTER COLUMN email DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_invitation_class_email_nonnull
  ON public.student_invitations (class_id, LOWER(email))
  WHERE email IS NOT NULL;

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

  IF v_role = 'student' AND v_reg_number IS NULL AND v_roll_number IS NOT NULL THEN
    SELECT registration_number INTO v_reg_number
    FROM public.student_invitations
    WHERE LOWER(roll_number) = LOWER(v_roll_number)
      AND status = 'pending'
      AND registration_number IS NOT NULL
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  INSERT INTO public.profiles (id, full_name, email, role, roll_number, registration_number, department)
  VALUES (NEW.id, v_full_name, LOWER(NEW.email), v_role, v_roll_number, v_reg_number, v_department)
  ON CONFLICT (id) DO NOTHING;

  -- Claim pending invitations matching either email OR roll_number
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
