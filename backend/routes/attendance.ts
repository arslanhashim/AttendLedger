import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import {
  requireAuth,
  requireTeacher,
  verifyAttendanceAuthority,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';
import { calculateAttendancePercentage, type AttendanceStatus } from '../utils/attendance.ts';

const router = Router();

const syncAttendanceSchema = z.object({
  class_id: z.string().uuid(),
  attendance_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(500).nullable().optional(),
  client_sync_id: z.string().max(120).nullable().optional(),
  records: z
    .array(
      z.object({
        student_id: z.string().uuid(),
        status: z.enum(['present', 'absent', 'late', 'excused']),
      })
    )
    .min(1),
});

const reviewSessionSchema = z.object({
  status: z.enum(['approved', 'flagged', 'finalized']),
});

const editRecordSchema = z.object({
  status: z.enum(['present', 'absent', 'late', 'excused']),
  reason: z.string().trim().min(2).max(300).optional().default('Edited by teacher'),
});

// Load enrolled roster + existing session for a specific class & date (for marking UI)
router.get('/session', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const date = typeof req.query.date === 'string' ? req.query.date : '';

    if (!classId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({ error: 'Valid classId and date (YYYY-MM-DD) are required.' });
      return;
    }

    const authority = await verifyAttendanceAuthority(user, classId, date);
    if (!authority.authorized && authority.code !== 'DELEGATION_EXPIRED') {
      res.status(403).json({ error: authority.reason, code: authority.code });
      return;
    }

    const supabase = getSupabaseAdmin();

    const [{ data: enrolled }, { data: session }] = await Promise.all([
      supabase
        .from('enrollments')
        .select(
          `
          student_id,
          profiles!enrollments_student_id_fkey (
            id,
            full_name,
            email,
            roll_number,
            registration_number
          )
        `
        )
        .eq('class_id', classId)
        .eq('status', 'active')
        .order('created_at', { ascending: true }),
      supabase
        .from('attendance_sessions')
        .select('*')
        .eq('class_id', classId)
        .eq('attendance_date', date)
        .maybeSingle(),
    ]);

    let records: Array<{ id: string; student_id: string; status: AttendanceStatus }> = [];
    if (session) {
      const { data: recs } = await supabase
        .from('attendance_records')
        .select('id, student_id, status')
        .eq('session_id', session.id);
      records = (recs || []) as Array<{ id: string; student_id: string; status: AttendanceStatus }>;
    }

    const students = (enrolled || []).map((e) => {
      const p = e.profiles as unknown as {
        id: string;
        full_name: string;
        email: string;
        roll_number: string | null;
        registration_number: string | null;
      };
      const existing = records.find((r) => r.student_id === p.id);
      return {
        ...p,
        record_id: existing?.id || null,
        status: existing?.status || 'present',
        isSelf: p.id === user.id,
      };
    });

    res.json({
      classInfo: authority.classRecord,
      actorRole: authority.actorRole,
      authorized: authority.authorized,
      authorizationWarning: authority.authorized ? null : authority.reason,
      session: session || null,
      students,
    });
  } catch (err) {
    next(err);
  }
});

// List sessions (Teacher: own classes; Student: enrolled classes / monitor classes)
router.get('/sessions', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();
    const classId = typeof req.query.classId === 'string' ? req.query.classId : null;
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const markedByRole = typeof req.query.markedByRole === 'string' ? req.query.markedByRole : null;

    let classIds: string[] = [];
    if (user.role === 'teacher') {
      const { data: cls } = await supabase
        .from('classes')
        .select('id')
        .eq('teacher_id', user.id);
      classIds = (cls || []).map((c) => c.id);
    } else {
      const { data: enr } = await supabase
        .from('enrollments')
        .select('class_id')
        .eq('student_id', user.id)
        .eq('status', 'active');
      classIds = (enr || []).map((e) => e.class_id);
    }

    if (classId) {
      classIds = classIds.filter((id) => id === classId);
    }

    if (classIds.length === 0) {
      res.json({ sessions: [] });
      return;
    }

    let query = supabase
      .from('attendance_sessions')
      .select(
        `
        *,
        classes!attendance_sessions_class_id_fkey ( id, class_name, subject_name, class_code, section ),
        profiles!attendance_sessions_marked_by_fkey ( id, full_name, role )
      `
      )
      .in('class_id', classIds)
      .order('attendance_date', { ascending: false });

    if (status) query = query.eq('status', status);
    if (markedByRole) query = query.eq('marked_by_role', markedByRole);

    const { data: sessions, error } = await query.limit(100);
    if (error) throw error;

    const sessionIds = (sessions || []).map((s) => s.id);
    let records: Array<{ session_id: string; student_id: string; status: AttendanceStatus }> = [];
    if (sessionIds.length > 0) {
      let recQuery = supabase
        .from('attendance_records')
        .select('session_id, student_id, status')
        .in('session_id', sessionIds);
      if (user.role === 'student') {
        // Check if student is active monitor for any session's class, otherwise scope strictly
        recQuery = recQuery.eq('student_id', user.id);
      }
      const { data: recs } = await recQuery;
      records = (recs || []) as Array<{ session_id: string; student_id: string; status: AttendanceStatus }>;
    }

    const enriched = (sessions || []).map((s) => {
      const sRecs = records.filter((r) => r.session_id === s.id);
      return {
        ...s,
        counts: {
          total: sRecs.length,
          present: sRecs.filter((r) => r.status === 'present').length,
          absent: sRecs.filter((r) => r.status === 'absent').length,
          late: sRecs.filter((r) => r.status === 'late').length,
          excused: sRecs.filter((r) => r.status === 'excused').length,
        },
      };
    });

    res.json({ sessions: enriched });
  } catch (err) {
    next(err);
  }
});

// Synchronize attendance session + records (used both online and by Dexie offline sync queue)
router.post(
  '/sync',
  requireAuth,
  validateBody(syncAttendanceSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const { class_id, attendance_date, records, notes, client_sync_id } = req.body;

      const authority = await verifyAttendanceAuthority(user, class_id, attendance_date);
      if (!authority.authorized) {
        res.status(403).json({
          error: authority.reason,
          code: authority.code || 'UNAUTHORIZED',
        });
        return;
      }

      const supabase = getSupabaseAdmin();

      // Enforce duplicate & finalized rules clearly before RPC
      const { data: existingSession } = await supabase
        .from('attendance_sessions')
        .select('id, marked_by_role, status')
        .eq('class_id', class_id)
        .eq('attendance_date', attendance_date)
        .maybeSingle();

      if (
        existingSession &&
        authority.actorRole === 'monitor' &&
        (existingSession.marked_by_role === 'teacher' ||
          existingSession.status === 'finalized' ||
          existingSession.status === 'approved')
      ) {
        res.status(409).json({
          error: 'An approved or teacher-marked attendance session already exists for this date.',
          code: 'DUPLICATE_FINALIZED_SESSION',
        });
        return;
      }

      // Filter out monitor attempting to mark their own status
      const sanitizedRecords =
        authority.actorRole === 'monitor'
          ? records.filter((r: { student_id: string }) => r.student_id !== user.id)
          : records;

      if (sanitizedRecords.length === 0) {
        res.status(400).json({ error: 'No valid student attendance records to synchronize.' });
        return;
      }

      const { data: sessionId, error: rpcError } = await supabase.rpc('sync_attendance_session', {
        p_class_id: class_id,
        p_attendance_date: attendance_date,
        p_actor_id: user.id,
        p_records: sanitizedRecords,
        p_notes: notes || null,
        p_client_sync_id: client_sync_id || null,
      });

      if (rpcError) {
        res.status(400).json({ error: rpcError.message });
        return;
      }

      // Check attendance threshold alerts for affected students & create teacher sync notification
      const classInfo = authority.classRecord!;
      const threshold = Number(classInfo.attendance_threshold || 75);

      const { data: allClassRecords } = await supabase
        .from('attendance_records')
        .select('student_id, status')
        .eq('class_id', class_id);

      const belowThresholdNotifications: Array<{
        user_id: string;
        title: string;
        message: string;
        type: string;
      }> = [];

      for (const rec of sanitizedRecords) {
        if (rec.status === 'absent') {
          const stuRecs = (allClassRecords || []).filter((r) => r.student_id === rec.student_id);
          const p = stuRecs.filter((r) => r.status === 'present').length;
          const l = stuRecs.filter((r) => r.status === 'late').length;
          const ex = stuRecs.filter((r) => r.status === 'excused').length;
          const pct = calculateAttendancePercentage(p, l, stuRecs.length, ex);

          if (stuRecs.length >= 2 && pct < threshold) {
            belowThresholdNotifications.push({
              user_id: rec.student_id,
              title: 'Attendance Below Threshold',
              message: `Your attendance in ${classInfo.class_name} (${classInfo.subject_name}) is ${pct.toFixed(2)}%, below the ${threshold}% requirement.`,
              type: 'alert',
            });
          }
        }
      }

      if (authority.actorRole === 'teacher') {
        belowThresholdNotifications.push({
          user_id: user.id,
          title: 'Attendance Synchronized',
          message: `Attendance for ${classInfo.class_name} (${classInfo.subject_name}) on ${attendance_date} was saved and synchronized.`,
          type: 'success',
        });
      }

      if (belowThresholdNotifications.length > 0) {
        await supabase.from('notifications').insert(belowThresholdNotifications);
      }

      res.json({
        synced: true,
        sessionId,
        markedByRole: authority.actorRole,
        status: authority.actorRole === 'teacher' ? 'finalized' : 'pending_review',
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/sessions/:sessionId/review',
  requireAuth,
  requireTeacher,
  validateBody(reviewSessionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { sessionId } = req.params;
      const { status } = req.body;

      const { data: session, error: findErr } = await supabase
        .from('attendance_sessions')
        .select('id, marked_by, marked_by_role, attendance_date, classes!inner(teacher_id, class_name)')
        .eq('id', sessionId)
        .single();

      const cls = session?.classes as unknown as { teacher_id: string; class_name: string } | undefined;
      if (findErr || !session || cls?.teacher_id !== req.user!.id) {
        res.status(404).json({ error: 'Attendance session not found or access denied.' });
        return;
      }

      const { data: updated, error } = await supabase
        .from('attendance_sessions')
        .update({ status })
        .eq('id', sessionId)
        .select('*')
        .single();

      if (error) throw error;

      if (session.marked_by_role === 'monitor') {
        await supabase.from('notifications').insert({
          user_id: session.marked_by,
          title: `Monitor Session ${status === 'flagged' ? 'Flagged' : 'Approved'}`,
          message: `Your attendance session for ${cls.class_name} on ${session.attendance_date} was marked as ${status} by the teacher.`,
          type: status === 'flagged' ? 'warning' : 'success',
        });
      }

      res.json({ session: updated });
    } catch (err) {
      next(err);
    }
  }
);

const editCellSchema = z.object({
  session_id: z.string().uuid(),
  student_id: z.string().uuid(),
  status: z.enum(['present', 'absent', 'late', 'excused']),
  reason: z.string().trim().min(2).max(300).optional().default('Updated from attendance register'),
});

router.patch(
  '/cell',
  requireAuth,
  requireTeacher,
  validateBody(editCellSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { session_id, student_id, status, reason } = req.body;

      const { data: session } = await supabase
        .from('attendance_sessions')
        .select('id, class_id, attendance_date, classes!inner(teacher_id, class_name)')
        .eq('id', session_id)
        .single();

      const cls = session?.classes as unknown as { teacher_id: string; class_name: string } | undefined;
      if (!session || cls?.teacher_id !== req.user!.id) {
        res.status(404).json({ error: 'Attendance session not found or access denied.' });
        return;
      }

      const { data: enrolled } = await supabase
        .from('enrollments')
        .select('id')
        .eq('class_id', session.class_id)
        .eq('student_id', student_id)
        .eq('status', 'active')
        .maybeSingle();

      if (!enrolled) {
        res.status(400).json({ error: 'Student is not actively enrolled in this class.' });
        return;
      }

      const { data: existing } = await supabase
        .from('attendance_records')
        .select('id, status')
        .eq('session_id', session_id)
        .eq('student_id', student_id)
        .maybeSingle();

      if (existing && existing.status === status) {
        res.json({ record: existing });
        return;
      }

      if (existing) {
        const { data: updated, error } = await supabase
          .from('attendance_records')
          .update({ status })
          .eq('id', existing.id)
          .select('*')
          .single();

        if (error) throw error;

        await supabase.from('attendance_audit_logs').insert({
          attendance_record_id: existing.id,
          changed_by: req.user!.id,
          old_status: existing.status,
          new_status: status,
          reason,
        });

        await supabase.from('notifications').insert({
          user_id: student_id,
          title: 'Attendance Updated',
          message: `Your attendance record for ${cls.class_name} (${session.attendance_date}) was updated from ${existing.status} to ${status}.`,
          type: 'info',
        });

        res.json({ record: updated });
        return;
      }

      const { data: inserted, error: insertErr } = await supabase
        .from('attendance_records')
        .insert({
          session_id,
          class_id: session.class_id,
          student_id,
          status,
        })
        .select('*')
        .single();

      if (insertErr) throw insertErr;

      await supabase.from('attendance_audit_logs').insert({
        attendance_record_id: inserted.id,
        changed_by: req.user!.id,
        old_status: null,
        new_status: status,
        reason,
      });

      res.json({ record: inserted });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/records/:recordId',
  requireAuth,
  requireTeacher,
  validateBody(editRecordSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { recordId } = req.params;
      const { status, reason } = req.body;

      const { data: record } = await supabase
        .from('attendance_records')
        .select('id, status, student_id, class_id, classes!inner(teacher_id, class_name)')
        .eq('id', recordId)
        .single();

      const cls = record?.classes as unknown as { teacher_id: string; class_name: string } | undefined;
      if (!record || cls?.teacher_id !== req.user!.id) {
        res.status(404).json({ error: 'Attendance record not found or access denied.' });
        return;
      }

      if (record.status === status) {
        res.json({ record });
        return;
      }

      const { data: updated, error } = await supabase
        .from('attendance_records')
        .update({ status })
        .eq('id', recordId)
        .select('*')
        .single();

      if (error) throw error;

      await supabase.from('attendance_audit_logs').insert({
        attendance_record_id: recordId,
        changed_by: req.user!.id,
        old_status: record.status,
        new_status: status,
        reason,
      });

      await supabase.from('notifications').insert({
        user_id: record.student_id,
        title: 'Attendance Updated',
        message: `Your attendance record for ${cls.class_name} was updated from ${record.status} to ${status}.`,
        type: 'info',
      });

      res.json({ record: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/records/:recordId/audit', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();
    const { recordId } = req.params;

    const { data: record } = await supabase
      .from('attendance_records')
      .select('id, student_id, classes!inner(teacher_id)')
      .eq('id', recordId)
      .single();

    const cls = record?.classes as unknown as { teacher_id: string } | undefined;
    if (!record) {
      res.status(404).json({ error: 'Record not found.' });
      return;
    }

    const canView =
      (user.role === 'teacher' && cls?.teacher_id === user.id) ||
      (user.role === 'student' && record.student_id === user.id);

    if (!canView) {
      res.status(403).json({ error: 'Access denied to audit logs.' });
      return;
    }

    const { data: logs, error } = await supabase
      .from('attendance_audit_logs')
      .select(
        `
        *,
        profiles!attendance_audit_logs_changed_by_fkey ( id, full_name, role )
      `
      )
      .eq('attendance_record_id', recordId)
      .order('changed_at', { ascending: false });

    if (error) throw error;
    res.json({ logs: logs || [] });
  } catch (err) {
    next(err);
  }
});

export default router;
