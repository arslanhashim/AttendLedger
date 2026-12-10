import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';

const router = Router();

const registerAttempts = new Map<string, { count: number; resetAt: number }>();

const registerSchema = z
  .object({
    role: z.enum(['teacher', 'student']),
    full_name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(6).max(128),
    roll_number: z.string().trim().max(50).nullable().optional(),
    registration_number: z.string().trim().max(50).nullable().optional(),
    department: z.string().trim().max(100).nullable().optional(),
  })
  .refine(
    (d) => d.role !== 'student' || (d.roll_number && d.roll_number.trim().length >= 1),
    { message: 'Roll number is required for student accounts.', path: ['roll_number'] }
  );

const updateProfileSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  roll_number: z.string().trim().max(50).nullable().optional(),
  registration_number: z.string().trim().max(50).nullable().optional(),
  department: z.string().trim().max(100).nullable().optional(),
});

router.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const entry = registerAttempts.get(ip);
    if (entry && now < entry.resetAt) {
      if (entry.count >= 25) {
        res.status(429).json({ error: 'Too many registration attempts. Please try again shortly.' });
        return;
      }
      entry.count += 1;
    } else {
      registerAttempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    }

    const { role, full_name, email, password, roll_number, registration_number, department } =
      req.body as z.infer<typeof registerSchema>;

    const supabase = getSupabaseAdmin();

    // Check duplicate email or roll number before auth creation
    const { data: existingEmail } = await supabase
      .from('profiles')
      .select('id')
      .ilike('email', email)
      .maybeSingle();

    if (existingEmail) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const cleanRoll = role === 'student' && roll_number ? roll_number.trim() : null;
    const cleanReg =
      role === 'student' && registration_number ? registration_number.trim() : null;

    if (cleanRoll) {
      const { data: existingRoll } = await supabase
        .from('profiles')
        .select('id')
        .eq('roll_number', cleanRoll)
        .maybeSingle();
      if (existingRoll) {
        res.status(409).json({ error: `Roll number ${cleanRoll} is already registered.` });
        return;
      }
    }

    // Create confirmed Supabase Auth user on server (bypasses Supabase 2-email/hr SMTP limit)
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        role,
        full_name,
        roll_number: cleanRoll,
        registration_number: cleanReg,
        department: department?.trim() || null,
      },
    });

    if (createErr || !created.user) {
      res.status(400).json({ error: createErr?.message || 'Unable to register account.' });
      return;
    }

    const userId = created.user.id;

    // Ensure profile exists & claim pending invitations (idempotent with handle_new_user trigger)
    await supabase.from('profiles').upsert(
      {
        id: userId,
        email,
        full_name,
        role,
        roll_number: cleanRoll,
        registration_number: cleanReg,
        department: department?.trim() || null,
      },
      { onConflict: 'id' }
    );

    if (role === 'student') {
      const { data: pendingInvs } = await supabase
        .from('student_invitations')
        .select('id, class_id, classes(class_name, subject_name)')
        .ilike('email', email)
        .eq('status', 'pending');

      for (const inv of pendingInvs || []) {
        await supabase
          .from('enrollments')
          .upsert(
            { class_id: inv.class_id, student_id: userId, status: 'active' },
            { onConflict: 'class_id,student_id' }
          );
        await supabase
          .from('student_invitations')
          .update({
            status: 'claimed',
            claimed_user_id: userId,
            claimed_at: new Date().toISOString(),
          })
          .eq('id', inv.id);

        const cls = inv.classes as unknown as { class_name: string; subject_name: string } | null;
        await supabase.from('notifications').insert({
          user_id: userId,
          title: 'New Class Enrollment',
          message: `You have been enrolled in ${cls?.class_name || 'your class'} (${cls?.subject_name || ''}).`,
          type: 'info',
        });
      }
    }

    res.status(201).json({
      registered: true,
      userId,
      email,
      role,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();

    let monitorAssignments: unknown[] = [];
    if (user.role === 'student') {
      const { data: monitors } = await supabase
        .from('class_monitors')
        .select(
          `
          id,
          class_id,
          is_active,
          created_at,
          classes!inner (
            id,
            class_name,
            subject_name,
            class_code,
            semester,
            section,
            teacher_id,
            profiles!classes_teacher_id_fkey ( full_name, email )
          )
        `
        )
        .eq('student_id', user.id)
        .eq('is_active', true);

      const { data: delegations } = await supabase
        .from('attendance_delegations')
        .select('id, class_id, delegation_type, target_date, is_active, start_time, end_time, created_at')
        .eq('monitor_id', user.id)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      const nowIso = new Date().toISOString();
      monitorAssignments = (monitors || []).map((m) => {
        const classDelegations = (delegations || []).filter((d) => d.class_id === m.class_id);
        const activeDelegation = classDelegations.find(
          (d) => d.is_active && nowIso >= d.start_time && nowIso <= d.end_time
        );
        return {
          ...m,
          activeDelegation: activeDelegation || null,
          delegations: classDelegations,
        };
      });
    }

    res.json({
      profile: user,
      monitorAssignments,
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/profile',
  requireAuth,
  validateBody(updateProfileSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const supabase = getSupabaseAdmin();
      const { full_name, roll_number, registration_number, department } = req.body;

      // Never allow updating role, id, or email through this endpoint
      const updatePayload: Record<string, unknown> = {
        full_name,
        department: department ?? user.department,
      };

      if (user.role === 'student') {
        if (roll_number !== undefined) updatePayload.roll_number = roll_number || null;
        if (registration_number !== undefined)
          updatePayload.registration_number = registration_number || null;
      }

      const { data, error } = await supabase
        .from('profiles')
        .update(updatePayload)
        .eq('id', user.id)
        .select('id, email, full_name, role, roll_number, registration_number, department')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      res.json({ profile: data });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/claim-invitations', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    if (user.role !== 'student') {
      res.json({ claimedCount: 0 });
      return;
    }

    const supabase = getSupabaseAdmin();
    const { data: pending } = await supabase
      .from('student_invitations')
      .select('id, class_id, roll_number, registration_number, classes(class_name, subject_name)')
      .ilike('email', user.email)
      .eq('status', 'pending');

    if (!pending || pending.length === 0) {
      res.json({ claimedCount: 0 });
      return;
    }

    let claimedCount = 0;
    for (const inv of pending) {
      await supabase
        .from('enrollments')
        .upsert({ class_id: inv.class_id, student_id: user.id, status: 'active' }, { onConflict: 'class_id,student_id' });

      await supabase
        .from('student_invitations')
        .update({ status: 'claimed', claimed_user_id: user.id, claimed_at: new Date().toISOString() })
        .eq('id', inv.id);

      const cls = inv.classes as unknown as { class_name: string; subject_name: string } | null;
      await supabase.from('notifications').insert({
        user_id: user.id,
        title: 'New Class Enrollment',
        message: `You have been enrolled in ${cls?.class_name || 'your class'} (${cls?.subject_name || ''}).`,
        type: 'info',
      });
      claimedCount += 1;
    }

    res.json({ claimedCount });
  } catch (err) {
    next(err);
  }
});

export default router;
