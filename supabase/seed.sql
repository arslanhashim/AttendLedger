-- ============================================================================
-- SMART CLASSROOM ATTENDANCE MANAGEMENT SYSTEM
-- Sample Seed Data Script (Run AFTER creating test accounts via Registration)
-- ============================================================================
-- Because public.profiles references auth.users(id), create your initial
-- Teacher and Student accounts through the application's /register page (or
-- Supabase Auth Dashboard) first, then run this script in Supabase SQL Editor
-- replacing the email addresses below if different.

DO $$
DECLARE
  v_teacher_id UUID;
  v_student1_id UUID;
  v_student2_id UUID;
  v_student3_id UUID;
  v_class1_id UUID;
  v_class2_id UUID;
  v_session1_id UUID;
  v_session2_id UUID;
BEGIN
  -- Lookup existing registered teacher & student profiles
  SELECT id INTO v_teacher_id FROM public.profiles WHERE role = 'teacher' ORDER BY created_at ASC LIMIT 1;
  SELECT id INTO v_student1_id FROM public.profiles WHERE role = 'student' ORDER BY created_at ASC OFFSET 0 LIMIT 1;
  SELECT id INTO v_student2_id FROM public.profiles WHERE role = 'student' ORDER BY created_at ASC OFFSET 1 LIMIT 1;
  SELECT id INTO v_student3_id FROM public.profiles WHERE role = 'student' ORDER BY created_at ASC OFFSET 2 LIMIT 1;

  IF v_teacher_id IS NULL THEN
    RAISE NOTICE 'No teacher profile found yet. Register a teacher account in the app first, then re-run seed.sql.';
    RETURN;
  END IF;

  -- Create sample classes
  INSERT INTO public.classes (teacher_id, class_name, subject_name, class_code, semester, academic_year, section, description, attendance_threshold)
  VALUES
    (v_teacher_id, 'BS Computer Science - 6th', 'Software Engineering', 'CS-301', 'Spring', '2025-2026', 'A', 'Core undergraduate software engineering lecture and lab course.', 75.00),
    (v_teacher_id, 'BS Computer Science - 6th', 'Database Management Systems', 'CS-304', 'Spring', '2025-2026', 'B', 'Relational modeling, SQL optimization, transactions, and security.', 75.00)
  ON CONFLICT DO NOTHING;

  SELECT id INTO v_class1_id FROM public.classes WHERE teacher_id = v_teacher_id AND class_code = 'CS-301' LIMIT 1;
  SELECT id INTO v_class2_id FROM public.classes WHERE teacher_id = v_teacher_id AND class_code = 'CS-304' LIMIT 1;

  -- Enroll available students
  IF v_class1_id IS NOT NULL AND v_student1_id IS NOT NULL THEN
    INSERT INTO public.enrollments (class_id, student_id) VALUES (v_class1_id, v_student1_id) ON CONFLICT DO NOTHING;
    -- Appoint student 1 as Class Monitor for CS-301
    INSERT INTO public.class_monitors (class_id, student_id, assigned_by, is_active)
    VALUES (v_class1_id, v_student1_id, v_teacher_id, TRUE)
    ON CONFLICT DO NOTHING;
  END IF;

  IF v_class1_id IS NOT NULL AND v_student2_id IS NOT NULL THEN
    INSERT INTO public.enrollments (class_id, student_id) VALUES (v_class1_id, v_student2_id) ON CONFLICT DO NOTHING;
  END IF;

  IF v_class1_id IS NOT NULL AND v_student3_id IS NOT NULL THEN
    INSERT INTO public.enrollments (class_id, student_id) VALUES (v_class1_id, v_student3_id) ON CONFLICT DO NOTHING;
  END IF;

  IF v_class2_id IS NOT NULL AND v_student1_id IS NOT NULL THEN
    INSERT INTO public.enrollments (class_id, student_id) VALUES (v_class2_id, v_student1_id) ON CONFLICT DO NOTHING;
  END IF;

  -- Sample attendance sessions
  IF v_class1_id IS NOT NULL AND v_student1_id IS NOT NULL THEN
    INSERT INTO public.attendance_sessions (class_id, teacher_id, attendance_date, marked_by, marked_by_role, status, notes)
    VALUES
      (v_class1_id, v_teacher_id, CURRENT_DATE - INTERVAL '2 days', v_teacher_id, 'teacher', 'finalized', 'Lecture 01: SDLC & Requirements'),
      (v_class1_id, v_teacher_id, CURRENT_DATE - INTERVAL '1 day', v_teacher_id, 'teacher', 'finalized', 'Lecture 02: Architecture Patterns')
    ON CONFLICT DO NOTHING;

    SELECT id INTO v_session1_id FROM public.attendance_sessions WHERE class_id = v_class1_id AND attendance_date = (CURRENT_DATE - INTERVAL '2 days')::DATE;
    SELECT id INTO v_session2_id FROM public.attendance_sessions WHERE class_id = v_class1_id AND attendance_date = (CURRENT_DATE - INTERVAL '1 day')::DATE;

    IF v_session1_id IS NOT NULL THEN
      INSERT INTO public.attendance_records (session_id, class_id, student_id, status) VALUES (v_session1_id, v_class1_id, v_student1_id, 'present') ON CONFLICT DO NOTHING;
      IF v_student2_id IS NOT NULL THEN
        INSERT INTO public.attendance_records (session_id, class_id, student_id, status) VALUES (v_session1_id, v_class1_id, v_student2_id, 'late') ON CONFLICT DO NOTHING;
      END IF;
      IF v_student3_id IS NOT NULL THEN
        INSERT INTO public.attendance_records (session_id, class_id, student_id, status) VALUES (v_session1_id, v_class1_id, v_student3_id, 'absent') ON CONFLICT DO NOTHING;
      END IF;
    END IF;

    IF v_session2_id IS NOT NULL THEN
      INSERT INTO public.attendance_records (session_id, class_id, student_id, status) VALUES (v_session2_id, v_class1_id, v_student1_id, 'present') ON CONFLICT DO NOTHING;
      IF v_student2_id IS NOT NULL THEN
        INSERT INTO public.attendance_records (session_id, class_id, student_id, status) VALUES (v_session2_id, v_class1_id, v_student2_id, 'present') ON CONFLICT DO NOTHING;
      END IF;
      IF v_student3_id IS NOT NULL THEN
        INSERT INTO public.attendance_records (session_id, class_id, student_id, status) VALUES (v_session2_id, v_class1_id, v_student3_id, 'excused') ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  END IF;
END $$;
