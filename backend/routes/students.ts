import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';
import { buildInternalStudentEmail } from '../utils/attendance.ts';

const router = Router();

const optionalEmailField = z
  .string()
  .trim()
  .toLowerCase()
  .refine((val) => val === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
    message: 'Invalid email address',
  })
  .optional()
  .default('');

const addStudentSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  roll_number: z.string().trim().min(1).max(50),
  email: optionalEmailField,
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
        roll_number: z.string().trim().min(1).max(50),
        email: optionalEmailField,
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

/**
 * Roll Number is the unique student identity:
 * - Finds an existing student by roll_number (or email if supplied)
 * - If not registered yet, pre-creates an inactive student account with a 32-byte random secret
 *   so the teacher can save and mark attendance immediately without waiting for student signup
 * - Claims any matching pending student_invitations and enrolls the student immediately
 */
async function enrollOrCreateStudentByRoll(params: {
  classId: string;
  className: string;
  subjectName: string;
  full_name: string;
  roll_number: string;
  email?: string | null;
  registration_number?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  const cleanRoll = params.roll_number.trim();
  const cleanName = params.full_name.trim();
  const cleanEmail = params.email?.trim().toLowerCase() || null;
  const cleanReg = params.registration_number?.trim() || null;

  // 1. Check if a profile already exists by roll_number first (primary unique identity)
  const { data: existingByRoll } = await supabase
    .from('profiles')
    .select('id, role, email, roll_number, registration_number, full_name')
    .ilike('roll_number', cleanRoll)
    .maybeSingle();

  let existingStudent = existingByRoll;

  if (existingStudent) {
    if (existingStudent.role !== 'student') {
      return {
        outcome: 'error' as const,
        reason: `Roll number ${cleanRoll} belongs to a non-student account.`,
      };
    }
    if (cleanEmail && existingStudent.email.toLowerCase() !== cleanEmail) {
      // Allow upgrading internal placeholder email if student didn't have a real email yet
      if (!existingStudent.email.endsWith('@student.attendledger.local')) {
        return {
          outcome: 'error' as const,
          reason: `Roll number ${cleanRoll} is already registered to ${existingStudent.email}.`,
        };
      }
    }
  } else if (cleanEmail) {
    const { data: existingByEmail } = await supabase
      .from('profiles')
      .select('id, role, email, roll_number, registration_number, full_name')
      .ilike('email', cleanEmail)
      .maybeSingle();

    if (existingByEmail) {
      if (existingByEmail.role !== 'student') {
        return {
          outcome: 'error' as const,
          reason: `Email ${cleanEmail} belongs to a non-student account.`,
        };
      }
      if (
        existingByEmail.roll_number &&
        existingByEmail.roll_number.toLowerCase() !== cleanRoll.toLowerCase()
      ) {
        return {
          outcome: 'error' as const,
          reason: `Email ${cleanEmail} is already assigned to roll number ${existingByEmail.roll_number}.`,
        };
      }
      existingStudent = existingByEmail;
    }
  }

  let studentId = existingStudent?.id || null;
  let wasCreatedNow = false;

  // 2. If no student account exists yet, create one using roll_number as identity
  if (!studentId) {
    const authEmail = cleanEmail || buildInternalStudentEmail(cleanRoll);
    const tempRandomSecret = crypto.randomBytes(32).toString('hex');

    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email: authEmail,
      password: tempRandomSecret,
      email_confirm: true,
      user_metadata: {
        role: 'student',
        full_name: cleanName,
        roll_number: cleanRoll,
        registration_number: cleanReg,
        account_activated: false,
      },
    });

    if (createErr || !created.user) {
      return {
        outcome: 'error' as const,
        reason: createErr?.message || `Unable to create student record for ${cleanRoll}.`,
      };
    }

    studentId = created.user.id;
    wasCreatedNow = true;

    const { error: profileErr } = await supabase.from('profiles').upsert(
      {
        id: studentId,
        full_name: cleanName,
        email: authEmail,
        role: 'student',
        roll_number: cleanRoll,
        registration_number: cleanReg,
      },
      { onConflict: 'id' }
    );

    if (profileErr) {
      return { outcome: 'error' as const, reason: profileErr.message };
    }
  } else if (cleanReg && !existingStudent?.registration_number) {
    await supabase
      .from('profiles')
      .update({ registration_number: cleanReg })
      .eq('id', studentId)
      .is('registration_number', null);
  }

  // 3. Check if already actively enrolled in this class
  const { data: existingEnrollment } = await supabase
    .from('enrollments')
    .select('id, status')
    .eq('class_id', params.classId)
    .eq('student_id', studentId)
    .maybeSingle();

  // Always mark any matching pending invitation in this class as claimed
  await supabase
    .from('student_invitations')
    .update({
      status: 'claimed',
      claimed_user_id: studentId,
      claimed_at: new Date().toISOString(),
    })
    .eq('class_id', params.classId)
    .ilike('roll_number', cleanRoll)
    .eq('status', 'pending');

  if (existingEnrollment && existingEnrollment.status === 'active') {
    return {
      outcome: 'skipped' as const,
      reason: `${cleanRoll} is already enrolled in this class.`,
    };
  }

  const { error: enrollErr } = await supabase.from('enrollments').upsert(
    {
      class_id: params.classId,
      student_id: studentId,
      status: 'active',
    },
    { onConflict: 'class_id,student_id' }
  );

  if (enrollErr) {
    return { outcome: 'error' as const, reason: enrollErr.message };
  }

  await supabase.from('notifications').insert({
    user_id: studentId,
    title: 'New Class Enrollment',
    message: `You have been enrolled in ${params.className} (${params.subjectName}).`,
    type: 'info',
  });

  return {
    outcome: wasCreatedNow ? ('created' as const) : ('enrolled' as const),
    studentId,
  };
}

router.post(
  '/',
  requireAuth,
  requireTeacher,
  validateBody(addStudentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { class_id, full_name, email, roll_number, registration_number } = req.body;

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

      const result = await enrollOrCreateStudentByRoll({
        classId: class_id,
        className: cls.class_name,
        subjectName: cls.subject_name,
        full_name,
        roll_number,
        email,
        registration_number,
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
      const { class_id, students } = req.body;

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
      let createdCount = 0;
      let skippedCount = 0;
      const errors: Array<{ row: number; email: string; roll_number: string; message: string }> = [];

      for (let idx = 0; idx < students.length; idx++) {
        const s = students[idx];
        const result = await enrollOrCreateStudentByRoll({
          classId: class_id,
          className: cls.class_name,
          subjectName: cls.subject_name,
          full_name: s.full_name,
          roll_number: s.roll_number,
          email: s.email,
          registration_number: s.registration_number,
        });

        if (result.outcome === 'enrolled') enrolledCount += 1;
        else if (result.outcome === 'created') createdCount += 1;
        else if (result.outcome === 'skipped') {
          skippedCount += 1;
          errors.push({
            row: idx + 1,
            email: s.email || '',
            roll_number: s.roll_number,
            message: result.reason || 'Already enrolled in this class.',
          });
        } else {
          errors.push({
            row: idx + 1,
            email: s.email || '',
            roll_number: s.roll_number,
            message: result.reason || 'Unable to enroll student.',
          });
        }
      }

      res.json({
        enrolledCount: enrolledCount + createdCount,
        existingEnrolledCount: enrolledCount,
        createdCount,
        invitedCount: 0,
        skippedCount,
        errorCount: errors.length,
        errors,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Convert any existing pending student_invitations rows directly into active enrolled students
router.post(
  '/activate-pending',
  requireAuth,
  requireTeacher,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const parsed = z
        .object({ class_id: z.string().uuid().optional().nullable() })
        .safeParse(req.body || {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid class_id.' });
        return;
      }
      const classIdFilter = parsed.data.class_id || null;

      let classQuery = supabase
        .from('classes')
        .select('id, class_name, subject_name')
        .eq('teacher_id', req.user!.id);

      if (classIdFilter) {
        classQuery = classQuery.eq('id', classIdFilter);
      }

      const { data: teacherClasses } = await classQuery;
      const classMap = new Map((teacherClasses || []).map((c) => [c.id, c]));
      const classIds = Array.from(classMap.keys());

      if (classIds.length === 0) {
        res.json({ enrolledCount: 0, skippedCount: 0, errorCount: 0 });
        return;
      }

      const { data: pendingInvs, error } = await supabase
        .from('student_invitations')
        .select('*')
        .in('class_id', classIds)
        .eq('status', 'pending');

      if (error) throw error;

      let enrolledCount = 0;
      let skippedCount = 0;
      let errorCount = 0;

      for (const inv of pendingInvs || []) {
        const cls = classMap.get(inv.class_id);
        if (!cls) continue;

        const result = await enrollOrCreateStudentByRoll({
          classId: inv.class_id,
          className: cls.class_name,
          subjectName: cls.subject_name,
          full_name: inv.full_name,
          roll_number: inv.roll_number,
          email: inv.email,
          registration_number: inv.registration_number,
        });

        if (result.outcome === 'enrolled' || result.outcome === 'created') enrolledCount += 1;
        else if (result.outcome === 'skipped') skippedCount += 1;
        else errorCount += 1;
      }

      res.json({ enrolledCount, skippedCount, errorCount });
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
