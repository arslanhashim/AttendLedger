import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';

const router = Router();

const addStudentSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().toLowerCase(),
  roll_number: z.string().trim().min(1).max(50),
  registration_number: z.string().trim().max(50).optional().default(''),
  class_id: z.string().uuid(),
  send_invite: z.boolean().optional().default(false),
});

const bulkImportSchema = z.object({
  class_id: z.string().uuid(),
  send_invites: z.boolean().optional().default(false),
  students: z
    .array(
      z.object({
        full_name: z.string().trim().min(2).max(120),
        email: z.string().trim().email().toLowerCase(),
        roll_number: z.string().trim().min(1).max(50),
        registration_number: z.string().trim().max(50).optional().default(''),
      })
    )
    .min(1)
    .max(500),
});

router.get('/', requireAuth, requireTeacher, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const classIdFilter = typeof req.query.classId === 'string' ? req.query.classId : null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const { data: teacherClasses } = await supabase
      .from('classes')
      .select('id, class_name, subject_name, class_code, section')
      .eq('teacher_id', req.user!.id);

    const classIds = (teacherClasses || []).map((c) => c.id);
    if (classIds.length === 0) {
      res.json({ students: [], invitations: [] });
      return;
    }

    const targetClassIds =
      classIdFilter && classIds.includes(classIdFilter) ? [classIdFilter] : classIds;

    const [{ data: enrollments, error: enrollErr }, { data: invitations, error: invErr }] =
      await Promise.all([
        supabase
          .from('enrollments')
          .select(
            `
            id,
            class_id,
            enrollment_date,
            status,
            student_id,
            profiles!enrollments_student_id_fkey (
              id,
              full_name,
              email,
              roll_number,
              registration_number
            ),
            classes!enrollments_class_id_fkey (
              id,
              class_name,
              subject_name,
              class_code,
              section
            )
          `
          )
          .in('class_id', targetClassIds)
          .eq('status', 'active')
          .order('created_at', { ascending: false }),
        supabase
          .from('student_invitations')
          .select(
            `
            *,
            classes!student_invitations_class_id_fkey (
              id,
              class_name,
              subject_name,
              class_code,
              section
            )
          `
          )
          .in('class_id', targetClassIds)
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ]);

    if (enrollErr) throw enrollErr;
    if (invErr) throw invErr;

    const filterFn = (name?: string | null, email?: string | null, roll?: string | null) => {
      if (!search) return true;
      return (
        (name || '').toLowerCase().includes(search) ||
        (email || '').toLowerCase().includes(search) ||
        (roll || '').toLowerCase().includes(search)
      );
    };

    const filteredStudents = (enrollments || []).filter((e) => {
      const p = e.profiles as unknown as {
        full_name?: string;
        email?: string;
        roll_number?: string;
      } | null;
      return filterFn(p?.full_name, p?.email, p?.roll_number);
    });

    const filteredInvitations = (invitations || []).filter((i) =>
      filterFn(i.full_name, i.email, i.roll_number)
    );

    res.json({ students: filteredStudents, invitations: filteredInvitations });
  } catch (err) {
    next(err);
  }
});

async function enrollOrInviteStudent(params: {
  teacherId: string;
  classId: string;
  className: string;
  subjectName: string;
  full_name: string;
  email: string;
  roll_number: string;
  registration_number?: string;
  send_invite?: boolean;
}) {
  const supabase = getSupabaseAdmin();

  // 1. Check if a student profile already exists by email or roll_number
  const { data: existingByEmail } = await supabase
    .from('profiles')
    .select('id, role, email, roll_number, full_name')
    .ilike('email', params.email)
    .maybeSingle();

  if (existingByEmail && existingByEmail.role !== 'student') {
    return {
      outcome: 'error' as const,
      reason: `Email ${params.email} belongs to a non-student account.`,
    };
  }

  let existingStudent = existingByEmail;

  if (!existingStudent) {
    const { data: existingByRoll } = await supabase
      .from('profiles')
      .select('id, role, email, roll_number, full_name')
      .eq('roll_number', params.roll_number)
      .maybeSingle();

    if (existingByRoll) {
      if (existingByRoll.email.toLowerCase() !== params.email.toLowerCase()) {
        return {
          outcome: 'error' as const,
          reason: `Roll number ${params.roll_number} is already registered to ${existingByRoll.email}.`,
        };
      }
      existingStudent = existingByRoll;
    }
  }

  // 2. If student account exists, enroll directly (preventing duplicate enrollment)
  if (existingStudent) {
    const { data: existingEnrollment } = await supabase
      .from('enrollments')
      .select('id, status')
      .eq('class_id', params.classId)
      .eq('student_id', existingStudent.id)
      .maybeSingle();

    if (existingEnrollment && existingEnrollment.status === 'active') {
      return {
        outcome: 'skipped' as const,
        reason: `${params.email} is already enrolled in this class.`,
      };
    }

    const { error: enrollErr } = await supabase.from('enrollments').upsert(
      {
        class_id: params.classId,
        student_id: existingStudent.id,
        status: 'active',
      },
      { onConflict: 'class_id,student_id' }
    );

    if (enrollErr) {
      return { outcome: 'error' as const, reason: enrollErr.message };
    }

    await supabase.from('notifications').insert({
      user_id: existingStudent.id,
      title: 'New Class Enrollment',
      message: `You have been enrolled in ${params.className} (${params.subjectName}).`,
      type: 'info',
    });

    return { outcome: 'enrolled' as const, studentId: existingStudent.id };
  }

  // 3. No auth account yet: create/update claimable invitation (never create insecure passwords)
  const { data: existingInv } = await supabase
    .from('student_invitations')
    .select('id, status')
    .eq('class_id', params.classId)
    .or(`email.ilike.${params.email},roll_number.eq.${params.roll_number}`)
    .maybeSingle();

  if (existingInv && existingInv.status === 'pending') {
    return {
      outcome: 'skipped' as const,
      reason: `Pending invitation already exists for ${params.email} / ${params.roll_number}.`,
    };
  }

  const { error: invErr } = await supabase.from('student_invitations').insert({
    class_id: params.classId,
    invited_by: params.teacherId,
    full_name: params.full_name,
    email: params.email,
    roll_number: params.roll_number,
    registration_number: params.registration_number || null,
    status: 'pending',
  });

  if (invErr) {
    return { outcome: 'error' as const, reason: invErr.message };
  }

  // Optional Supabase email invitation if requested by teacher
  if (params.send_invite) {
    await supabase.auth.admin.inviteUserByEmail(params.email, {
      data: {
        role: 'student',
        full_name: params.full_name,
        roll_number: params.roll_number,
        registration_number: params.registration_number || '',
      },
    });
  }

  return { outcome: 'invited' as const };
}

router.post(
  '/',
  requireAuth,
  requireTeacher,
  validateBody(addStudentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { class_id, full_name, email, roll_number, registration_number, send_invite } = req.body;

      const { data: cls } = await supabase
        .from('classes')
        .select('id, class_name, subject_name')
        .eq('id', class_id)
        .eq('teacher_id', req.user!.id)
        .single();

      if (!cls) {
        res.status(404).json({ error: 'Class not found or access denied.' });
        return;
      }

      const result = await enrollOrInviteStudent({
        teacherId: req.user!.id,
        classId: class_id,
        className: cls.class_name,
        subjectName: cls.subject_name,
        full_name,
        email,
        roll_number,
        registration_number,
        send_invite,
      });

      if (result.outcome === 'error') {
        res.status(400).json({ error: result.reason });
        return;
      }

      res.status(result.outcome === 'skipped' ? 200 : 201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/bulk-import',
  requireAuth,
  requireTeacher,
  validateBody(bulkImportSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { class_id, students, send_invites } = req.body;

      const { data: cls } = await supabase
        .from('classes')
        .select('id, class_name, subject_name')
        .eq('id', class_id)
        .eq('teacher_id', req.user!.id)
        .single();

      if (!cls) {
        res.status(404).json({ error: 'Class not found or access denied.' });
        return;
      }

      let enrolledCount = 0;
      let invitedCount = 0;
      let skippedCount = 0;
      const errors: Array<{ row: number; email: string; roll_number: string; message: string }> = [];

      for (let idx = 0; idx < students.length; idx++) {
        const s = students[idx];
        const result = await enrollOrInviteStudent({
          teacherId: req.user!.id,
          classId: class_id,
          className: cls.class_name,
          subjectName: cls.subject_name,
          full_name: s.full_name,
          email: s.email,
          roll_number: s.roll_number,
          registration_number: s.registration_number,
          send_invite: send_invites,
        });

        if (result.outcome === 'enrolled') enrolledCount += 1;
        else if (result.outcome === 'invited') invitedCount += 1;
        else if (result.outcome === 'skipped') {
          skippedCount += 1;
          errors.push({
            row: idx + 1,
            email: s.email,
            roll_number: s.roll_number,
            message: result.reason,
          });
        } else {
          errors.push({
            row: idx + 1,
            email: s.email,
            roll_number: s.roll_number,
            message: result.reason,
          });
        }
      }

      res.json({
        enrolledCount,
        invitedCount,
        skippedCount,
        errorCount: errors.length,
        errors,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  '/invitations/:id',
  requireAuth,
  requireTeacher,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data: inv } = await supabase
        .from('student_invitations')
        .select('id, class_id, classes!inner(teacher_id)')
        .eq('id', req.params.id)
        .single();

      const cls = inv?.classes as unknown as { teacher_id: string } | undefined;
      if (!inv || cls?.teacher_id !== req.user!.id) {
        res.status(404).json({ error: 'Invitation not found or access denied.' });
        return;
      }

      await supabase.from('student_invitations').delete().eq('id', inv.id);
      res.json({ deletedId: inv.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
