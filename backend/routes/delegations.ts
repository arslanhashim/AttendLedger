import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';

const router = Router();

const delegationSchema = z.object({
  class_id: z.string().uuid(),
  monitor_id: z.string().uuid(),
  delegation_type: z.enum(['single_session', 'scheduled']),
  target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  start_time: z.string().datetime(),
  end_time: z.string().datetime(),
});

router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();

    if (user.role === 'teacher') {
      const { data, error } = await supabase
        .from('attendance_delegations')
        .select(
          `
          *,
          profiles!attendance_delegations_monitor_id_fkey ( id, full_name, roll_number, email ),
          classes!attendance_delegations_class_id_fkey ( id, class_name, subject_name, class_code )
        `
        )
        .eq('teacher_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      res.json({ delegations: data || [] });
      return;
    }

    const { data, error } = await supabase
      .from('attendance_delegations')
      .select(
        `
        *,
        classes!attendance_delegations_class_id_fkey ( id, class_name, subject_name, class_code )
      `
      )
      .eq('monitor_id', user.id)
      .order('created_at', { ascending: false });

    if (error) throw error;
    res.json({ delegations: data || [] });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireAuth,
  requireTeacher,
  validateBody(delegationSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { class_id, monitor_id, delegation_type, target_date, start_time, end_time } = req.body;

      if (new Date(end_time) <= new Date(start_time)) {
        res.status(400).json({ error: 'End time must be after start time.' });
        return;
      }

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

      const { data: activeMon } = await supabase
        .from('class_monitors')
        .select('id')
        .eq('class_id', class_id)
        .eq('student_id', monitor_id)
        .eq('is_active', true)
        .maybeSingle();

      if (!activeMon) {
        res.status(400).json({ error: 'Selected student is not the active monitor for this class.' });
        return;
      }

      // Deactivate older active delegations for this monitor+class to keep a clean active window
      await supabase
        .from('attendance_delegations')
        .update({ is_active: false })
        .eq('class_id', class_id)
        .eq('monitor_id', monitor_id)
        .eq('is_active', true);

      const { data: delegation, error } = await supabase
        .from('attendance_delegations')
        .insert({
          class_id,
          teacher_id: req.user!.id,
          monitor_id,
          delegation_type,
          target_date: target_date || null,
          is_active: true,
          start_time,
          end_time,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      await supabase.from('notifications').insert({
        user_id: monitor_id,
        title: 'Monitor Permissions Activated',
        message: `You are authorized to mark attendance for ${cls.class_name} (${cls.subject_name}) until ${new Date(end_time).toLocaleString()}.`,
        type: 'success',
      });

      res.status(201).json({ delegation });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id/deactivate',
  requireAuth,
  requireTeacher,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data: delegation } = await supabase
        .from('attendance_delegations')
        .select('id, monitor_id, class_id, classes!inner(class_name)')
        .eq('id', req.params.id)
        .eq('teacher_id', req.user!.id)
        .single();

      if (!delegation) {
        res.status(404).json({ error: 'Delegation not found or access denied.' });
        return;
      }

      const { error } = await supabase
        .from('attendance_delegations')
        .update({ is_active: false })
        .eq('id', delegation.id);

      if (error) throw error;

      const cls = delegation.classes as unknown as { class_name: string } | undefined;
      await supabase.from('notifications').insert({
        user_id: delegation.monitor_id,
        title: 'Monitor Permissions Deactivated',
        message: `Your attendance marking delegation for ${cls?.class_name || 'your class'} has been deactivated.`,
        type: 'warning',
      });

      res.json({ deactivatedId: delegation.id });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
