import { Router } from 'express';
import { z } from 'zod';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import { validateBody } from '../middleware/error.ts';
import { calculateAttendancePercentage, type AttendanceStatus } from '../utils/attendance.ts';

const router = Router();

const classSchema = z.object({
  class_name: z.string().trim().min(2).max(120),
  subject_name: z.string().trim().min(2).max(120),
  class_code: z.string().trim().min(2).max(40),
  semester: z.string().trim().min(1).max(40),
  academic_year: z.string().trim().min(4).max(30),
  section: z.string().trim().min(1).max(20),
  description: z.string().trim().max(500).optional().default(''),
  attendance_threshold: z.coerce.number().min(0).max(100).default(75),
});

router.get('/', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();

    if (user.role === 'teacher') {
      const { data: classes, error } = await supabase
        .from('classes')
        .select('*')
        .eq('teacher_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const classIds = (classes || []).map((c) => c.id);
      if (classIds.length === 0) {
        res.json({ classes: [] });
        return;
      }

      const [{ data: enrollments }, { data: sessions }, { data: records }, { data: monitors }] =
        await Promise.all([
          supabase
            .from('enrollments')
            .select('class_id, student_id')
            .in('class_id', classIds)
            .eq('status', 'active'),
          supabase.from('attendance_sessions').select('id, class_id').in('class_id', classIds),
          supabase.from('attendance_records').select('class_id, status').in('class_id', classIds),
          supabase
            .from('class_monitors')
            .select('class_id, student_id, is_active, profiles!class_monitors_student_id_fkey(full_name, roll_number)')
            .in('class_id', classIds)
            .eq('is_active', true),
        ]);

      const enriched = (classes || []).map((cls) => {
        const studentCount = (enrollments || []).filter((e) => e.class_id === cls.id).length;
        const sessionCount = (sessions || []).filter((s) => s.class_id === cls.id).length;
        const classRecords = (records || []).filter((r) => r.class_id === cls.id);
        const present = classRecords.filter((r) => r.status === 'present').length;
        const late = classRecords.filter((r) => r.status === 'late').length;
        const excused = classRecords.filter((r) => r.status === 'excused').length;
        const avgAttendance = calculateAttendancePercentage(
          present,
          late,
          classRecords.length,
          excused
        );
        const activeMonitor = (monitors || []).find((m) => m.class_id === cls.id) || null;

        return {
          ...cls,
          studentCount,
          sessionCount,
          avgAttendance,
          activeMonitor,
        };
      });

      res.json({ classes: enriched });
      return;
    }

    // Student role: fetch enrolled classes with teacher info & student's own attendance stats
    const { data: enrollments, error: enrollErr } = await supabase
      .from('enrollments')
      .select(
        `
        class_id,
        enrollment_date,
        classes!inner (
          *,
          profiles!classes_teacher_id_fkey ( id, full_name, email )
        )
      `
      )
      .eq('student_id', user.id)
      .eq('status', 'active');

    if (enrollErr) throw enrollErr;

    const classIds = (enrollments || []).map((e) => e.class_id);
    if (classIds.length === 0) {
      res.json({ classes: [] });
      return;
    }

    const [{ data: sessions }, { data: records }, { data: monitorRows }] = await Promise.all([
      supabase.from('attendance_sessions').select('id, class_id').in('class_id', classIds),
      supabase
        .from('attendance_records')
        .select('class_id, status')
        .in('class_id', classIds)
        .eq('student_id', user.id),
      supabase
        .from('class_monitors')
        .select('class_id, is_active')
        .in('class_id', classIds)
        .eq('student_id', user.id)
        .eq('is_active', true),
    ]);

    const studentClasses = (enrollments || []).map((e) => {
      const cls = e.classes as unknown as Record<string, unknown> & {
        id: string;
        profiles: { id: string; full_name: string; email: string };
      };
      const classSessions = (sessions || []).filter((s) => s.class_id === cls.id);
      const myRecords = (records || []).filter((r) => r.class_id === cls.id);
      const present = myRecords.filter((r) => r.status === 'present').length;
      const late = myRecords.filter((r) => r.status === 'late').length;
      const absent = myRecords.filter((r) => r.status === 'absent').length;
      const excused = myRecords.filter((r) => r.status === 'excused').length;
      const percentage = calculateAttendancePercentage(
        present,
        late,
        myRecords.length,
        excused
      );
      const isMonitor = (monitorRows || []).some((m) => m.class_id === cls.id);

      return {
        ...cls,
        teacherName: cls.profiles?.full_name || 'Instructor',
        teacherEmail: cls.profiles?.email || '',
        enrollmentDate: e.enrollment_date,
        totalSessions: classSessions.length,
        recordedSessions: myRecords.length,
        presentCount: present,
        lateCount: late,
        absentCount: absent,
        excusedCount: excused,
        attendancePercentage: percentage,
        isMonitor,
      };
    });

    res.json({ classes: studentClasses });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireAuth,
  requireTeacher,
  validateBody(classSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('classes')
        .insert({
          ...req.body,
          teacher_id: req.user!.id,
        })
        .select('*')
        .single();

      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }

      res.status(201).json({ classItem: data });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/:id', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const classId = req.params.id;
    const supabase = getSupabaseAdmin();

    const { data: cls, error } = await supabase
      .from('classes')
      .select('*, profiles!classes_teacher_id_fkey(id, full_name, email)')
      .eq('id', classId)
      .single();

    if (error || !cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const isOwner = user.role === 'teacher' && cls.teacher_id === user.id;
    let isEnrolled = false;
    let isMonitor = false;

    if (!isOwner) {
      const { data: enrollment } = await supabase
        .from('enrollments')
        .select('id')
        .eq('class_id', classId)
        .eq('student_id', user.id)
        .eq('status', 'active')
        .maybeSingle();

      isEnrolled = Boolean(enrollment);
      if (!isEnrolled) {
        res.status(403).json({ error: 'Access denied to this class.' });
        return;
      }

      const { data: monitor } = await supabase
        .from('class_monitors')
        .select('id')
        .eq('class_id', classId)
        .eq('student_id', user.id)
        .eq('is_active', true)
        .maybeSingle();
      isMonitor = Boolean(monitor);
    }

    let students: unknown[] = [];
    let invitations: unknown[] = [];

    if (isOwner || isMonitor) {
      const { data: enrolled } = await supabase
        .from('enrollments')
        .select(
          `
          id,
          enrollment_date,
          status,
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
        .order('created_at', { ascending: true });

      const { data: classRecords } = await supabase
        .from('attendance_records')
        .select('student_id, status')
        .eq('class_id', classId);

      students = (enrolled || []).map((e) => {
        const stu = e.profiles as unknown as {
          id: string;
          full_name: string;
          email: string;
          roll_number: string | null;
          registration_number: string | null;
        };
        const stuRecords = (classRecords || []).filter((r) => r.student_id === e.student_id);
        const present = stuRecords.filter((r) => r.status === 'present').length;
        const late = stuRecords.filter((r) => r.status === 'late').length;
        const absent = stuRecords.filter((r) => r.status === 'absent').length;
        const excused = stuRecords.filter((r) => r.status === 'excused').length;

        return {
          enrollment_id: e.id,
          enrollment_date: e.enrollment_date,
          ...stu,
          stats: {
            present,
            late,
            absent,
            excused,
            total: stuRecords.length,
            percentage: calculateAttendancePercentage(present, late, stuRecords.length, excused),
          },
        };
      });

      if (isOwner) {
        const { data: invs } = await supabase
          .from('student_invitations')
          .select('*')
          .eq('class_id', classId)
          .eq('status', 'pending')
          .order('created_at', { ascending: false });
        invitations = invs || [];
      }
    } else {
      // Student sees only their own attendance summary for this class
      const { data: myRecords } = await supabase
        .from('attendance_records')
        .select('status')
        .eq('class_id', classId)
        .eq('student_id', user.id);

      const recs = (myRecords || []) as Array<{ status: AttendanceStatus }>;
      const present = recs.filter((r) => r.status === 'present').length;
      const late = recs.filter((r) => r.status === 'late').length;
      const absent = recs.filter((r) => r.status === 'absent').length;
      const excused = recs.filter((r) => r.status === 'excused').length;

      students = [
        {
          id: user.id,
          full_name: user.full_name,
          email: user.email,
          roll_number: user.roll_number,
          stats: {
            present,
            late,
            absent,
            excused,
            total: recs.length,
            percentage: calculateAttendancePercentage(present, late, recs.length, excused),
          },
        },
      ];
    }

    res.json({ classItem: cls, students, invitations, isOwner, isMonitor });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id',
  requireAuth,
  requireTeacher,
  validateBody(classSchema.partial()),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('classes')
        .update(req.body)
        .eq('id', req.params.id)
        .eq('teacher_id', req.user!.id)
        .select('*')
        .single();

      if (error || !data) {
        res.status(404).json({ error: error?.message || 'Class not found or access denied.' });
        return;
      }

      res.json({ classItem: data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/:id', requireAuth, requireTeacher, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('classes')
      .delete()
      .eq('id', req.params.id)
      .eq('teacher_id', req.user!.id)
      .select('id')
      .single();

    if (error || !data) {
      res.status(404).json({ error: error?.message || 'Class not found or access denied.' });
      return;
    }

    res.json({ deletedId: data.id });
  } catch (err) {
    next(err);
  }
});

export default router;
