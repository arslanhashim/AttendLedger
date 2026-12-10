import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';

const router = Router();

const assignMonitorSchema = z.object({
  class_id: z.string().uuid(),
  student_id: z.string().uuid(),
});

router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();

    if (user.role === 'teacher') {
      const { data: classes } = await supabase
        .from('classes')
        .select('id')
        .eq('teacher_id', user.id);

      const classIds = (classes || []).map((c) => c.id);
      if (classIds.length === 0) {
        res.json({ monitors: [], delegations: [] });
        return;
      }

      const [{ data: monitors, error: monErr }, { data: delegations, error: delErr }] =
        await Promise.all([
          supabase
            .from('class_monitors')
            .select(
              `
              *,
              profiles!class_monitors_student_id_fkey ( id, full_name, email, roll_number ),
              classes!class_monitors_class_id_fkey ( id, class_name, subject_name, class_code, section )
            `
            )
            .in('class_id', classIds)
            .order('created_at', { ascending: false }),
          supabase
            .from('attendance_delegations')
            .select(
              `
              *,
              profiles!attendance_delegations_monitor_id_fkey ( id, full_name, roll_number ),
              classes!attendance_delegations_class_id_fkey ( id, class_name, subject_name, class_code )
            `
            )
            .in('class_id', classIds)
            .order('created_at', { ascending: false }),
        ]);

      if (monErr) throw monErr;
      if (delErr) throw delErr;

      res.json({ monitors: monitors || [], delegations: delegations || [] });
      return;
    }

    // Student role: return only their own monitor assignments & delegations
    const [{ data: monitors }, { data: delegations }] = await Promise.all([
      supabase
        .from('class_monitors')
        .select(
          `
          *,
          classes!class_monitors_class_id_fkey (
            id,
            class_name,
            subject_name,
            class_code,
            section,
            semester,
            profiles!classes_teacher_id_fkey ( id, full_name, email )
          )
        `
        )
        .eq('student_id', user.id)
        .eq('is_active', true),
      supabase
        .from('attendance_delegations')
        .select('*')
        .eq('monitor_id', user.id)
        .order('created_at', { ascending: false }),
    ]);

    res.json({ monitors: monitors || [], delegations: delegations || [] });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireAuth,
  requireTeacher,
  validateBody(assignMonitorSchema),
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

      const { data: enrollment } = await supabase
        .from('enrollments')
        .select('id')
        .eq('class_id', class_id)
        .eq('student_id', student_id)
        .eq('status', 'active')
        .maybeSingle();

      if (!enrollment) {
        res.status(400).json({ error: 'Student must be actively enrolled in this class to become monitor.' });
        return;
      }

      // Deactivate previous active monitor & delegations for this class
      await supabase
        .from('class_monitors')
        .update({ is_active: false })
        .eq('class_id', class_id)
        .eq('is_active', true);

      await supabase
        .from('attendance_delegations')
        .update({ is_active: false })
        .eq('class_id', class_id)
        .eq('is_active', true);

      const { data: monitor, error } = await supabase
        .from('class_monitors')
        .insert({
          class_id,
          student_id,
          assigned_by: req.user!.id,
          is_active: true,
        })
        .select(
          `
          *,
          profiles!class_monitors_student_id_fkey ( id, full_name, email, roll_number )
        `
        )
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await supabase.from('notifications').insert({
        user_id: student_id,
        title: 'Class Monitor Appointment',
        message: `You have been appointed as Class Monitor for ${cls.class_name} (${cls.subject_name}).`,
        type: 'info',
      });

      res.status(201).json({ monitor });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/:id', requireAuth, requireTeacher, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: mon } = await supabase
      .from('class_monitors')
      .select('id, class_id, student_id, classes!inner(teacher_id, class_name)')
      .eq('id', req.params.id)
      .single();

    const cls = mon?.classes as unknown as { teacher_id: string; class_name: string } | undefined;
    if (!mon || cls?.teacher_id !== req.user!.id) {
      res.status(404).json({ error: 'Monitor assignment not found or access denied.' });
      return;
    }

    await supabase.from('class_monitors').update({ is_active: false }).eq('id', mon.id);
    await supabase
      .from('attendance_delegations')
      .update({ is_active: false })
      .eq('class_id', mon.class_id)
      .eq('monitor_id', mon.student_id);

    await supabase.from('notifications').insert({
      user_id: mon.student_id,
      title: 'Monitor Role Removed',
      message: `Your Class Monitor responsibilities for ${cls.class_name} have ended.`,
      type: 'info',
    });

    res.json({ deactivatedId: mon.id });
  } catch (err) {
    next(err);
  }
});

export default router;
