import { Router } from 'express';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';

const router = Router();

router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;
    res.json({ notifications: data || [] });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/read', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', req.params.id)
      .eq('user_id', req.user!.id)
      .select('*')
      .single();

    if (error || !data) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ notification: data });
  } catch (err) {
    next(err);
  }
});

router.patch('/read-all', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', req.user!.id)
      .eq('is_read', false);

    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
