import type { NextFunction, Request, Response } from 'express';
import { getConfigStatus } from '../config/env.ts';
import { getSupabaseAdmin } from '../config/supabase.ts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  role: 'teacher' | 'student';
  roll_number: string | null;
  registration_number: string | null;
  department: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  accessToken?: string;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const config = getConfigStatus();
    if (!config.ready) {
      res.status(503).json({
        error: 'Supabase is not configured on the server. Add SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.',
        code: 'SUPABASE_NOT_CONFIGURED',
      });
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing or invalid authorization token.' });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Empty authorization token.' });
      return;
    }

    const supabase = getSupabaseAdmin();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(token);

    if (authError || !user) {
      res.status(401).json({ error: 'Invalid or expired session token.' });
      return;
    }

    let { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, roll_number, registration_number, department')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) {
      res.status(500).json({ error: profileError.message });
      return;
    }

    if (!profile) {
      const meta = (user.user_metadata || {}) as Record<string, unknown>;
      const rawRole = typeof meta.role === 'string' ? meta.role : 'student';
      const safeRole: 'teacher' | 'student' = rawRole === 'teacher' ? 'teacher' : 'student';
      const email = (user.email || '').toLowerCase();
      const fullName =
        typeof meta.full_name === 'string' && meta.full_name.trim().length >= 2
          ? meta.full_name.trim()
          : email.split('@')[0] || 'User';
      let rollNumber =
        safeRole === 'student' && typeof meta.roll_number === 'string' && meta.roll_number.trim()
          ? meta.roll_number.trim()
          : null;
      let regNumber =
        safeRole === 'student' &&
        typeof meta.registration_number === 'string' &&
        meta.registration_number.trim()
          ? meta.registration_number.trim()
          : null;
      const department =
        typeof meta.department === 'string' && meta.department.trim()
          ? meta.department.trim()
          : null;

      if (safeRole === 'student' && !rollNumber && email) {
        const { data: inv } = await supabase
          .from('student_invitations')
          .select('roll_number, registration_number')
          .ilike('email', email)
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (inv) {
          rollNumber = inv.roll_number;
          regNumber = regNumber || inv.registration_number;
        }
      }

      const { data: createdProfile, error: createErr } = await supabase
        .from('profiles')
        .upsert(
          {
            id: user.id,
            email,
            full_name: fullName,
            role: safeRole,
            roll_number: rollNumber,
            registration_number: regNumber,
            department,
          },
          { onConflict: 'id' }
        )
        .select('id, email, full_name, role, roll_number, registration_number, department')
        .single();

      if (createErr || !createdProfile) {
        res.status(500).json({
          error: createErr?.message || 'Unable to provision user profile.',
        });
        return;
      }

      profile = createdProfile;

      // Claim any pending student invitations matching this email
      if (safeRole === 'student' && email) {
        const { data: pendingInvs } = await supabase
          .from('student_invitations')
          .select('id, class_id, classes(class_name, subject_name)')
          .ilike('email', email)
          .eq('status', 'pending');

        for (const inv of pendingInvs || []) {
          await supabase
            .from('enrollments')
            .upsert(
              { class_id: inv.class_id, student_id: user.id, status: 'active' },
              { onConflict: 'class_id,student_id' }
            );
          await supabase
            .from('student_invitations')
            .update({
              status: 'claimed',
              claimed_user_id: user.id,
              claimed_at: new Date().toISOString(),
            })
            .eq('id', inv.id);
        }
      }
    }

    req.user = profile as AuthenticatedUser;
    req.accessToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireTeacher(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'teacher') {
    res.status(403).json({ error: 'Teacher privileges required for this operation.' });
    return;
  }
  next();
}

export function requireStudent(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'student') {
    res.status(403).json({ error: 'Student account required for this operation.' });
    return;
  }
  next();
}

export async function verifyAttendanceAuthority(
  user: AuthenticatedUser,
  classId: string,
  attendanceDate: string
): Promise<{
  authorized: boolean;
  actorRole: 'teacher' | 'monitor' | null;
  reason?: string;
  code?: string;
  classRecord?: {
    id: string;
    teacher_id: string;
    class_name: string;
    subject_name: string;
    attendance_threshold: number;
  };
}> {
  const supabase = getSupabaseAdmin();

  const { data: classRecord, error: classErr } = await supabase
    .from('classes')
    .select('id, teacher_id, class_name, subject_name, attendance_threshold')
    .eq('id', classId)
    .single();

  if (classErr || !classRecord) {
    return { authorized: false, actorRole: null, reason: 'Class not found.', code: 'CLASS_NOT_FOUND' };
  }

  if (user.role === 'teacher' && classRecord.teacher_id === user.id) {
    return { authorized: true, actorRole: 'teacher', classRecord };
  }

  if (user.role === 'student') {
    const { data: monitor } = await supabase
      .from('class_monitors')
      .select('id, is_active')
      .eq('class_id', classId)
      .eq('student_id', user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (!monitor) {
      return {
        authorized: false,
        actorRole: null,
        reason: 'You are not an active class monitor for this class.',
        code: 'NOT_MONITOR',
      };
    }

    const nowIso = new Date().toISOString();
    const { data: delegations } = await supabase
      .from('attendance_delegations')
      .select('id, delegation_type, target_date, start_time, end_time, is_active')
      .eq('class_id', classId)
      .eq('monitor_id', user.id)
      .eq('is_active', true);

    const activeDelegation = (delegations || []).find((d) => {
      const inTimeWindow = nowIso >= d.start_time && nowIso <= d.end_time;
      const matchesSingleDate =
        d.delegation_type !== 'single_session' || !d.target_date || d.target_date === attendanceDate;
      return inTimeWindow && matchesSingleDate;
    });

    if (!activeDelegation) {
      return {
        authorized: false,
        actorRole: 'monitor',
        reason:
          'Monitor attendance permissions are currently inactive or expired. Local records are preserved for teacher review.',
        code: 'DELEGATION_EXPIRED',
        classRecord,
      };
    }

    return { authorized: true, actorRole: 'monitor', classRecord };
  }

  return {
    authorized: false,
    actorRole: null,
    reason: 'Forbidden: you do not have access to mark attendance for this class.',
    code: 'FORBIDDEN',
  };
}
