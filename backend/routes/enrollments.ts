import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';

const router = Router();

const enrollSchema = z.object({
  class_id: z.string().uuid(),
  student_id: z.string().uuid(),
});

router.post(
  '/',
  requireAuth,
  requireTeacher,
  validateBody(enrollSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { class_id, student_id } = req.body;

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

      const { data: student } = await supabase
        .from('profiles')
        .select('id, role')
        .eq('id', student_id)
        .eq('role', 'student')
        .single();

      if (!student) {
        res.status(404).json({ error: 'Student account not found.' });
        return;
      }

      const { data, error } = await supabase
        .from('enrollments')
        .upsert({ class_id, student_id, status: 'active' }, { onConflict: 'class_id,student_id' })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await supabase.from('notifications').insert({
        user_id: student_id,
        title: 'New Class Enrollment',
        message: `You have been enrolled in ${cls.class_name} (${cls.subject_name}).`,
        type: 'info',
      });

      res.status(201).json({ enrollment: data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/:id', requireAuth, requireTeacher, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: enrollment } = await supabase
      .from('enrollments')
      .select('id, class_id, student_id, classes!inner(teacher_id)')
      .eq('id', req.params.id)
      .single();

    const cls = enrollment?.classes as unknown as { teacher_id: string } | undefined;
    if (!enrollment || cls?.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Enrollment not found or access denied.' });
      return;
    }

    // Also deactivate monitor role if this student was monitor of the class
    await supabase
      .from('class_monitors')
      .update({ is_active: false })
      .eq('class_id', enrollment.class_id)
      .eq('student_id', enrollment.student_id);

    await supabase
      .from('attendance_delegations')
      .update({ is_active: false })
      .eq('class_id', enrollment.class_id)
      .eq('monitor_id', enrollment.student_id);

    const { error } = await supabase.from('enrollments').delete().eq('id', enrollment.id);
    if (error) throw error;

    res.json({ deletedId: enrollment.id });
  } catch (err) {
    next(err);
  }
});

export default router;
