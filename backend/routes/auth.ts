import { createClient } from '@supabase/supabase-js';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.ts';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';
import { buildInternalStudentEmail } from '../utils/attendance.ts';

const router = Router();

const authAttempts = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (entry && now < entry.resetAt) {
    if (entry.count >= 25) return false;
    entry.count += 1;
  } else {
    authAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
  }
  return true;
}

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Roll number or email is required').max(120),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

const registerSchema = z
  .object({
    role: z.enum(['teacher', 'student']),
    full_name: z.string().trim().min(2).max(120),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
        message: 'Enter a valid email address.',
      })
      .optional()
      .default(''),
    password: z.string().min(6).max(128),
    roll_number: z.string().trim().max(50).nullable().optional(),
    registration_number: z.string().trim().max(50).nullable().optional(),
    department: z.string().trim().max(100).nullable().optional(),
  })
  .refine(
    (d) => d.role !== 'teacher' || (d.email && d.email.length >= 3),
    { message: 'University email is required for teacher accounts.', path: ['email'] }
  )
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

router.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`login:${ip}`)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }

    const { identifier, password } = req.body as z.infer<typeof loginSchema>;
    const cleanIdentifier = identifier.trim();
    const supabase = getSupabaseAdmin();

    let resolvedEmail: string | null = null;
    if (cleanIdentifier.includes('@')) {
      resolvedEmail = cleanIdentifier.toLowerCase();
    } else {
      const { data: profile } = await supabase
        .from('profiles')
        .select('email')
        .ilike('roll_number', cleanIdentifier)
        .maybeSingle();
      resolvedEmail = profile?.email || null;
    }

    if (!resolvedEmail) {
      res.status(401).json({ error: 'Invalid roll number/email or password.' });
      return;
    }

    const authClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await authClient.auth.signInWithPassword({
      email: resolvedEmail,
      password,
    });

    if (error || !data.session) {
      res.status(401).json({
        error:
          error?.message && !error.message.toLowerCase().includes('invalid login')
            ? error.message
            : 'Invalid roll number/email or password.',
      });
      return;
    }

    res.json({ session: data.session });
  } catch (err) {
    next(err);
  }
});

router.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`register:${ip}`)) {
      res.status(429).json({ error: 'Too many registration attempts. Please try again shortly.' });
      return;
    }

    const { role, full_name, email, password, roll_number, registration_number, department } =
      req.body as z.infer<typeof registerSchema>;

    const supabase = getSupabaseAdmin();
    const cleanEmail = email?.trim().toLowerCase() || '';
    const cleanRoll = role === 'student' && roll_number ? roll_number.trim() : null;
    const cleanReg =
      role === 'student' && registration_number ? registration_number.trim() : null;

    // If student already exists from teacher bulk import (pre-enrolled), allow first-time password activation
    if (role === 'student' && cleanRoll) {
      const { data: existingByRoll } = await supabase
        .from('profiles')
        .select('id, full_name, email, roll_number, registration_number, role')
        .ilike('roll_number', cleanRoll)
        .maybeSingle();

      if (existingByRoll) {
        if (existingByRoll.role !== 'student') {
          res.status(409).json({ error: `Roll number ${cleanRoll} is unavailable.` });
          return;
        }

        const { data: authLookup } = await supabase.auth.admin.getUserById(existingByRoll.id);
        const isActivated = authLookup?.user?.user_metadata?.account_activated !== false;

        if (isActivated) {
          res.status(409).json({
            error: `Roll number ${cleanRoll} is already activated. Please sign in with your Roll Number and password.`,
          });
          return;
        }

        // Verify student's name matches the pre-enrolled roster entry before setting password
        const normalizeName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
        if (normalizeName(existingByRoll.full_name) !== normalizeName(full_name)) {
          res.status(403).json({
            error: `Roll number ${cleanRoll} is pre-enrolled, but Full Name does not match the class roster. Enter your exact enrolled name or contact your teacher.`,
          });
          return;
        }

        let targetAuthEmail = existingByRoll.email;
        if (cleanEmail && cleanEmail !== existingByRoll.email.toLowerCase()) {
          const { data: emailConflict } = await supabase
            .from('profiles')
            .select('id')
            .ilike('email', cleanEmail)
            .neq('id', existingByRoll.id)
            .maybeSingle();
          if (emailConflict) {
            res.status(409).json({ error: 'An account with this email already exists.' });
            return;
          }
          targetAuthEmail = cleanEmail;
        }

        const { error: updateAuthErr } = await supabase.auth.admin.updateUserById(existingByRoll.id, {
          password,
          email: targetAuthEmail,
          email_confirm: true,
          user_metadata: {
            ...(authLookup?.user?.user_metadata || {}),
            role: 'student',
            full_name: full_name.trim(),
            roll_number: existingByRoll.roll_number || cleanRoll,
            registration_number: cleanReg || existingByRoll.registration_number,
            department: department?.trim() || null,
            account_activated: true,
          },
        });

        if (updateAuthErr) {
          res.status(400).json({ error: updateAuthErr.message });
          return;
        }

        await supabase
          .from('profiles')
          .update({
            email: targetAuthEmail,
            full_name: full_name.trim(),
            registration_number: cleanReg || existingByRoll.registration_number,
            department: department?.trim() || null,
          })
          .eq('id', existingByRoll.id);

        res.status(200).json({
          registered: true,
          activated: true,
          userId: existingByRoll.id,
          authEmail: targetAuthEmail,
          role: 'student',
        });
        return;
      }
    }

    const authEmail =
      cleanEmail || (cleanRoll ? buildInternalStudentEmail(cleanRoll) : '');

    if (!authEmail) {
      res.status(400).json({ error: 'Email or roll number is required.' });
      return;
    }

    // Check duplicate email before auth creation
    const { data: existingEmail } = await supabase
      .from('profiles')
      .select('id')
      .ilike('email', authEmail)
      .maybeSingle();

    if (existingEmail) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    // Create confirmed Supabase Auth user on server
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email: authEmail,
      password,
      email_confirm: true,
      user_metadata: {
        role,
        full_name,
        roll_number: cleanRoll,
        registration_number: cleanReg,
        department: department?.trim() || null,
        account_activated: true,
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
        email: authEmail,
        full_name,
        role,
        roll_number: cleanRoll,
        registration_number: cleanReg,
        department: department?.trim() || null,
      },
      { onConflict: 'id' }
    );

    if (role === 'student') {
      const [{ data: byEmail }, { data: byRoll }] = await Promise.all([
        cleanEmail
          ? supabase
              .from('student_invitations')
              .select('id, class_id, registration_number, classes(class_name, subject_name)')
              .ilike('email', cleanEmail)
              .eq('status', 'pending')
          : Promise.resolve({ data: [] }),
        cleanRoll
          ? supabase
              .from('student_invitations')
              .select('id, class_id, registration_number, classes(class_name, subject_name)')
              .ilike('roll_number', cleanRoll)
              .eq('status', 'pending')
          : Promise.resolve({ data: [] }),
      ]);

      const pendingMap = new Map<
        string,
        { id: string; class_id: string; registration_number: string | null; classes: unknown }
      >();
      for (const inv of [...(byEmail || []), ...(byRoll || [])]) {
        pendingMap.set(inv.id, inv);
      }

      for (const inv of pendingMap.values()) {
        if (!cleanReg && inv.registration_number) {
          await supabase
            .from('profiles')
            .update({ registration_number: inv.registration_number })
            .eq('id', userId)
            .is('registration_number', null);
        }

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
      authEmail,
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
    const [{ data: byEmail }, { data: byRoll }] = await Promise.all([
      supabase
        .from('student_invitations')
        .select('id, class_id, roll_number, registration_number, classes(class_name, subject_name)')
        .ilike('email', user.email)
        .eq('status', 'pending'),
      user.roll_number
        ? supabase
            .from('student_invitations')
            .select('id, class_id, roll_number, registration_number, classes(class_name, subject_name)')
            .ilike('roll_number', user.roll_number)
            .eq('status', 'pending')
        : Promise.resolve({ data: [] }),
    ]);

    const pendingMap = new Map<
      string,
      { id: string; class_id: string; roll_number: string; registration_number: string | null; classes: unknown }
    >();
    for (const inv of [...(byEmail || []), ...(byRoll || [])]) {
      pendingMap.set(inv.id, inv);
    }

    if (pendingMap.size === 0) {
      res.json({ claimedCount: 0 });
      return;
    }

    let claimedCount = 0;
    for (const inv of pendingMap.values()) {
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
