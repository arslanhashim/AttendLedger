import { Router } from 'express';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  calculateAttendancePercentage,
  compareStudentRegNo,
  formatRegisterDate,
  type AttendanceStatus,
} from '../utils/attendance.ts';

const router = Router();

router.get('/dashboard', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();

    if (user.role === 'teacher') {
      const { data: classes } = await supabase
        .from('classes')
        .select('id, class_name, subject_name, class_code, section, attendance_threshold')
        .eq('teacher_id', user.id);

      const classList = classes || [];
      const classIds = classList.map((c) => c.id);

      if (classIds.length === 0) {
        res.json({
          summary: {
            totalClasses: 0,
            totalStudents: 0,
            totalSessions: 0,
            averageAttendance: 0,
            pendingReviewSessions: 0,
          },
          trends: [],
          presentVsAbsent: [],
          classComparison: [],
          monthlyOverview: [],
          recentActivity: [],
        });
        return;
      }

      const [{ data: enrollments }, { data: sessions }, { data: records }] = await Promise.all([
        supabase
          .from('enrollments')
          .select('class_id, student_id')
          .in('class_id', classIds)
          .eq('status', 'active'),
        supabase
          .from('attendance_sessions')
          .select(
            `
            id,
            class_id,
            attendance_date,
            marked_by_role,
            status,
            created_at,
            profiles!attendance_sessions_marked_by_fkey ( full_name ),
            classes!attendance_sessions_class_id_fkey ( class_name, subject_name, class_code )
          `
          )
          .in('class_id', classIds)
          .order('attendance_date', { ascending: false }),
        supabase
          .from('attendance_records')
          .select('session_id, class_id, student_id, status')
          .in('class_id', classIds),
      ]);

      const uniqueStudents = new Set((enrollments || []).map((e) => e.student_id));
      const sessionList = sessions || [];
      const recordList = (records || []) as Array<{
        session_id: string;
        class_id: string;
        student_id: string;
        status: AttendanceStatus;
      }>;

      const totalPresent = recordList.filter((r) => r.status === 'present').length;
      const totalLate = recordList.filter((r) => r.status === 'late').length;
      const totalAbsent = recordList.filter((r) => r.status === 'absent').length;
      const totalExcused = recordList.filter((r) => r.status === 'excused').length;

      const averageAttendance = calculateAttendancePercentage(
        totalPresent,
        totalLate,
        recordList.length,
        totalExcused
      );

      // Attendance trends by recent sessions (chronological)
      const trends = [...sessionList]
        .slice(0, 14)
        .reverse()
        .map((s) => {
          const sRecs = recordList.filter((r) => r.session_id === s.id);
          const p = sRecs.filter((r) => r.status === 'present').length;
          const l = sRecs.filter((r) => r.status === 'late').length;
          const ex = sRecs.filter((r) => r.status === 'excused').length;
          const ab = sRecs.filter((r) => r.status === 'absent').length;
          return {
            date: s.attendance_date,
            percentage: calculateAttendancePercentage(p, l, sRecs.length, ex),
            present: p + l,
            absent: ab,
          };
        });

      const presentVsAbsent = [
        { name: 'Present', value: totalPresent, color: '#16a34a' },
        { name: 'Late', value: totalLate, color: '#d97706' },
        { name: 'Absent', value: totalAbsent, color: '#dc2626' },
        { name: 'Excused', value: totalExcused, color: '#64748b' },
      ];

      const classComparison = classList.map((cls) => {
        const cRecs = recordList.filter((r) => r.class_id === cls.id);
        const p = cRecs.filter((r) => r.status === 'present').length;
        const l = cRecs.filter((r) => r.status === 'late').length;
        const ex = cRecs.filter((r) => r.status === 'excused').length;
        return {
          classCode: cls.class_code,
          className: `${cls.class_code} (${cls.section})`,
          percentage: calculateAttendancePercentage(p, l, cRecs.length, ex),
          sessions: sessionList.filter((s) => s.class_id === cls.id).length,
        };
      });

      const monthMap = new Map<
        string,
        { present: number; late: number; absent: number; excused: number; total: number }
      >();
      for (const s of sessionList) {
        const monthKey = s.attendance_date.slice(0, 7);
        const entry = monthMap.get(monthKey) || {
          present: 0,
          late: 0,
          absent: 0,
          excused: 0,
          total: 0,
        };
        const sRecs = recordList.filter((r) => r.session_id === s.id);
        for (const r of sRecs) {
          entry[r.status] += 1;
          entry.total += 1;
        }
        monthMap.set(monthKey, entry);
      }

      const monthlyOverview = Array.from(monthMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, counts]) => ({
          month,
          present: counts.present + counts.late,
          absent: counts.absent,
          excused: counts.excused,
          percentage: calculateAttendancePercentage(
            counts.present,
            counts.late,
            counts.total,
            counts.excused
          ),
        }));

      res.json({
        summary: {
          totalClasses: classList.length,
          totalStudents: uniqueStudents.size,
          totalSessions: sessionList.length,
          averageAttendance,
          pendingReviewSessions: sessionList.filter((s) => s.status === 'pending_review').length,
        },
        trends,
        presentVsAbsent,
        classComparison,
        monthlyOverview,
        recentActivity: sessionList.slice(0, 8),
      });
      return;
    }

    // Student Dashboard Metrics
    const { data: enrollments } = await supabase
      .from('enrollments')
      .select(
        `
        class_id,
        classes!inner (
          id,
          class_name,
          subject_name,
          class_code,
          section,
          attendance_threshold,
          profiles!classes_teacher_id_fkey ( full_name )
        )
      `
      )
      .eq('student_id', user.id)
      .eq('status', 'active');

    const { data: myRecords } = await supabase
      .from('attendance_records')
      .select(
        `
        id,
        class_id,
        status,
        created_at,
        attendance_sessions!inner ( id, attendance_date, marked_by_role, status )
      `
      )
      .eq('student_id', user.id)
      .order('created_at', { ascending: false });

    const records = ((myRecords || []) as unknown) as Array<{
      id: string;
      class_id: string;
      status: AttendanceStatus;
      created_at: string;
      attendance_sessions: {
        id: string;
        attendance_date: string;
        marked_by_role: string;
        status: string;
      };
    }>;

    const totalPresent = records.filter((r) => r.status === 'present').length;
    const totalLate = records.filter((r) => r.status === 'late').length;
    const totalExcused = records.filter((r) => r.status === 'excused').length;

    const overallPercentage = calculateAttendancePercentage(
      totalPresent,
      totalLate,
      records.length,
      totalExcused
    );

    const subjectBreakdown = (enrollments || []).map((e) => {
      const cls = e.classes as unknown as {
        id: string;
        class_name: string;
        subject_name: string;
        class_code: string;
        section: string;
        attendance_threshold: number;
        profiles: { full_name: string };
      };
      const cRecs = records.filter((r) => r.class_id === cls.id);
      const p = cRecs.filter((r) => r.status === 'present').length;
      const l = cRecs.filter((r) => r.status === 'late').length;
      const ab = cRecs.filter((r) => r.status === 'absent').length;
      const ex = cRecs.filter((r) => r.status === 'excused').length;
      const pct = calculateAttendancePercentage(p, l, cRecs.length, ex);

      return {
        classId: cls.id,
        className: cls.class_name,
        subjectName: cls.subject_name,
        classCode: cls.class_code,
        section: cls.section,
        teacherName: cls.profiles?.full_name || 'Instructor',
        threshold: Number(cls.attendance_threshold || 75),
        totalSessions: cRecs.length,
        present: p,
        late: l,
        absent: ab,
        excused: ex,
        percentage: pct,
        belowThreshold: cRecs.length > 0 && pct < Number(cls.attendance_threshold || 75),
      };
    });

    res.json({
      summary: {
        totalEnrolledClasses: (enrollments || []).length,
        overallPercentage,
        totalSessions: records.length,
        presentCount: totalPresent,
        lateCount: totalLate,
        absentCount: records.filter((r) => r.status === 'absent').length,
        excusedCount: totalExcused,
      },
      subjectBreakdown,
      recentActivity: records.slice(0, 10),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/history', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();

    const classId = typeof req.query.classId === 'string' ? req.query.classId : null;
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : null;
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const markedByRole = typeof req.query.markedByRole === 'string' ? req.query.markedByRole : null;
    const date = typeof req.query.date === 'string' ? req.query.date : null;
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : null;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : null;
    const month = typeof req.query.month === 'string' ? req.query.month : null; // YYYY-MM

    let allowedClassIds: string[] = [];
    if (user.role === 'teacher') {
      const { data: cls } = await supabase
        .from('classes')
        .select('id')
        .eq('teacher_id', user.id);
      allowedClassIds = (cls || []).map((c) => c.id);
    } else {
      const { data: enr } = await supabase
        .from('enrollments')
        .select('class_id')
        .eq('student_id', user.id)
        .eq('status', 'active');
      allowedClassIds = (enr || []).map((e) => e.class_id);
    }

    if (classId) {
      allowedClassIds = allowedClassIds.filter((id) => id === classId);
    }

    if (allowedClassIds.length === 0) {
      res.json({ records: [], summary: { present: 0, absent: 0, late: 0, excused: 0, total: 0, percentage: 0 } });
      return;
    }

    let query = supabase
      .from('attendance_records')
      .select(
        `
        id,
        session_id,
        class_id,
        student_id,
        status,
        updated_at,
        profiles!attendance_records_student_id_fkey ( id, full_name, roll_number, email ),
        classes!attendance_records_class_id_fkey ( id, class_name, subject_name, class_code, section ),
        attendance_sessions!inner (
          id,
          attendance_date,
          marked_by,
          marked_by_role,
          status,
          notes,
          profiles!attendance_sessions_marked_by_fkey ( full_name )
        )
      `
      )
      .in('class_id', allowedClassIds);

    if (user.role === 'student') {
      // Students strictly see ONLY their own attendance records
      query = query.eq('student_id', user.id);
    } else if (studentId) {
      query = query.eq('student_id', studentId);
    }

    if (status) query = query.eq('status', status);
    if (markedByRole) query = query.eq('attendance_sessions.marked_by_role', markedByRole);
    if (date) query = query.eq('attendance_sessions.attendance_date', date);
    if (startDate) query = query.gte('attendance_sessions.attendance_date', startDate);
    if (endDate) query = query.lte('attendance_sessions.attendance_date', endDate);
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const monthStart = `${month}-01`;
      const [y, m] = month.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const monthEnd = `${month}-${String(lastDay).padStart(2, '0')}`;
      query = query
        .gte('attendance_sessions.attendance_date', monthStart)
        .lte('attendance_sessions.attendance_date', monthEnd);
    }

    const { data, error } = await query.limit(500);
    if (error) throw error;

    const sorted = (data || []).sort((a, b) => {
      const da = (a.attendance_sessions as unknown as { attendance_date: string }).attendance_date;
      const db = (b.attendance_sessions as unknown as { attendance_date: string }).attendance_date;
      return db.localeCompare(da);
    });

    const present = sorted.filter((r) => r.status === 'present').length;
    const late = sorted.filter((r) => r.status === 'late').length;
    const absent = sorted.filter((r) => r.status === 'absent').length;
    const excused = sorted.filter((r) => r.status === 'excused').length;

    res.json({
      records: sorted,
      summary: {
        present,
        late,
        absent,
        excused,
        total: sorted.length,
        percentage: calculateAttendancePercentage(present, late, sorted.length, excused),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Class Attendance Register Matrix (S# | Reg. No. | Student Name | Date Columns | Present | Absent | Leave | Late | %)
router.get('/matrix', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = req.user!;
    const supabase = getSupabaseAdmin();
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const reportType = typeof req.query.reportType === 'string' ? req.query.reportType : 'complete';
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : '';
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    const month = typeof req.query.month === 'string' ? req.query.month : '';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';

    if (!classId) {
      res.status(400).json({ error: 'classId is required.' });
      return;
    }

    const { data: cls } = await supabase
      .from('classes')
      .select('id, teacher_id, class_name, subject_name, class_code, semester, academic_year, section, attendance_threshold')
      .eq('id', classId)
      .single();

    if (!cls) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const isOwner = user.role === 'teacher' && cls.teacher_id === user.id;
    let isMonitor = false;
    if (!isOwner) {
      const { data: monitor } = await supabase
        .from('class_monitors')
        .select('id')
        .eq('class_id', classId)
        .eq('student_id', user.id)
        .eq('is_active', true)
        .maybeSingle();
      isMonitor = Boolean(monitor);
    }

    if (!isOwner && !isMonitor) {
      res.status(403).json({ error: 'Access denied to class attendance register.' });
      return;
    }

    const { data: enrollments } = await supabase
      .from('enrollments')
      .select(
        `
        student_id,
        profiles!enrollments_student_id_fkey ( id, full_name, roll_number, registration_number, email )
      `
      )
      .eq('class_id', classId)
      .eq('status', 'active');

    let sessionQuery = supabase
      .from('attendance_sessions')
      .select('id, attendance_date, marked_by_role, status, notes')
      .eq('class_id', classId)
      .order('attendance_date', { ascending: true });

    if (reportType === 'daily' && date) {
      sessionQuery = sessionQuery.eq('attendance_date', date);
    } else if (reportType === 'monthly' && month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      sessionQuery = sessionQuery
        .gte('attendance_date', `${month}-01`)
        .lte('attendance_date', `${month}-${String(lastDay).padStart(2, '0')}`);
    } else if (reportType === 'custom' && startDate && endDate) {
      sessionQuery = sessionQuery
        .gte('attendance_date', startDate)
        .lte('attendance_date', endDate);
    }

    const { data: sessions } = await sessionQuery;
    const sessionList = (sessions || []).map((s) => {
      const { dateLabel, dayLabel } = formatRegisterDate(s.attendance_date);
      return {
        id: s.id,
        attendance_date: s.attendance_date,
        dateLabel,
        dayLabel,
        marked_by_role: s.marked_by_role as 'teacher' | 'monitor',
        status: s.status,
        notes: s.notes || null,
      };
    });

    const sessionIds = sessionList.map((s) => s.id);
    let records: Array<{ id: string; session_id: string; student_id: string; status: AttendanceStatus }> = [];

    if (sessionIds.length > 0) {
      let recQuery = supabase
        .from('attendance_records')
        .select('id, session_id, student_id, status')
        .in('session_id', sessionIds);
      if (reportType === 'student' && studentId) {
        recQuery = recQuery.eq('student_id', studentId);
      }
      const { data: recs } = await recQuery;
      records = (recs || []) as Array<{
        id: string;
        session_id: string;
        student_id: string;
        status: AttendanceStatus;
      }>;
    }

    const students = (enrollments || [])
      .map(
        (e) =>
          e.profiles as unknown as {
            id: string;
            full_name: string;
            roll_number: string | null;
            registration_number: string | null;
            email: string;
          }
      )
      .filter((s) => (reportType === 'student' && studentId ? s.id === studentId : true))
      .sort(compareStudentRegNo);

    const threshold = Number(cls.attendance_threshold || 75);
    const rows = students.map((stu, idx) => {
      const stuRecs = records.filter((r) => r.student_id === stu.id);
      const marks: Record<string, { recordId: string; status: AttendanceStatus }> = {};
      for (const r of stuRecs) {
        marks[r.session_id] = { recordId: r.id, status: r.status };
      }

      const presentCount = stuRecs.filter((r) => r.status === 'present').length;
      const absentCount = stuRecs.filter((r) => r.status === 'absent').length;
      const lateCount = stuRecs.filter((r) => r.status === 'late').length;
      const leaveCount = stuRecs.filter((r) => r.status === 'excused').length;
      const percentage = calculateAttendancePercentage(
        presentCount,
        lateCount,
        stuRecs.length,
        leaveCount
      );

      return {
        serialNumber: idx + 1,
        studentId: stu.id,
        regNo: stu.registration_number || stu.roll_number || 'N/A',
        rollNumber: stu.roll_number,
        registrationNumber: stu.registration_number,
        studentName: stu.full_name,
        email: stu.email,
        marks,
        presentCount,
        absentCount,
        lateCount,
        leaveCount,
        totalMarked: stuRecs.length,
        percentage,
        belowThreshold: stuRecs.length > 0 && percentage < threshold,
      };
    });

    res.json({
      classInfo: cls,
      canEdit: isOwner,
      sessions: sessionList,
      rows,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
