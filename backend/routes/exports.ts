import { Router } from 'express';
import * as XLSX from 'xlsx';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import { calculateAttendancePercentage, type AttendanceStatus } from '../utils/attendance.ts';

const router = Router();

router.get('/excel', requireAuth, requireTeacher, async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const reportType =
      typeof req.query.reportType === 'string' ? req.query.reportType : 'complete';
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : '';
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    const month = typeof req.query.month === 'string' ? req.query.month : '';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : '';

    if (!classId) {
      res.status(400).json({ error: 'Please select a class to export.' });
      return;
    }

    const { data: cls } = await supabase
      .from('classes')
      .select('*')
      .eq('id', classId)
      .eq('teacher_id', req.user!.id)
      .single();

    if (!cls) {
      res.status(404).json({ error: 'Class not found or access denied.' });
      return;
    }

    const { data: enrollments } = await supabase
      .from('enrollments')
      .select(
        `
        student_id,
        profiles!enrollments_student_id_fkey ( id, full_name, roll_number, email )
      `
      )
      .eq('class_id', classId)
      .eq('status', 'active');

    let sessionQuery = supabase
      .from('attendance_sessions')
      .select('id, attendance_date, marked_by_role, status')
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
    const sessionList = sessions || [];
    const sessionIds = sessionList.map((s) => s.id);

    let records: Array<{
      session_id: string;
      student_id: string;
      status: AttendanceStatus;
    }> = [];

    if (sessionIds.length > 0) {
      let recQuery = supabase
        .from('attendance_records')
        .select('session_id, student_id, status')
        .in('session_id', sessionIds);
      if (reportType === 'student' && studentId) {
        recQuery = recQuery.eq('student_id', studentId);
      }
      const { data: recs } = await recQuery;
      records = (recs || []) as Array<{
        session_id: string;
        student_id: string;
        status: AttendanceStatus;
      }>;
    }

    const students = (enrollments || [])
      .map((e) => e.profiles as unknown as { id: string; full_name: string; roll_number: string | null; email: string })
      .filter((s) => (reportType === 'student' && studentId ? s.id === studentId : true))
      .sort((a, b) => (a.roll_number || '').localeCompare(b.roll_number || ''));

    const wb = XLSX.utils.book_new();

    // Sheet 1: Summary Report
    const summaryHeader: unknown[][] = [
      [`SMART CLASSROOM ATTENDANCE REPORT — ${reportType.toUpperCase()}`],
      [`Class: ${cls.class_name} | Subject: ${cls.subject_name} (${cls.class_code}) | Section: ${cls.section}`],
      [`Semester: ${cls.semester} | Academic Year: ${cls.academic_year} | Threshold: ${cls.attendance_threshold}%`],
      [`Generated At: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`],
      [],
      [
        'Roll Number',
        'Student Name',
        'Email',
        'Total Sessions',
        'Total Present',
        'Total Late',
        'Total Absent',
        'Total Excused',
        'Attendance Percentage (%)',
        'Threshold Status',
      ],
    ];

    let totalPresentAll = 0;
    let totalLateAll = 0;
    let totalAbsentAll = 0;
    let totalExcusedAll = 0;
    let totalRecordsAll = 0;

    for (const stu of students) {
      const stuRecs = records.filter((r) => r.student_id === stu.id);
      const present = stuRecs.filter((r) => r.status === 'present').length;
      const late = stuRecs.filter((r) => r.status === 'late').length;
      const absent = stuRecs.filter((r) => r.status === 'absent').length;
      const excused = stuRecs.filter((r) => r.status === 'excused').length;
      const pct = calculateAttendancePercentage(present, late, stuRecs.length, excused);

      totalPresentAll += present;
      totalLateAll += late;
      totalAbsentAll += absent;
      totalExcusedAll += excused;
      totalRecordsAll += stuRecs.length;

      summaryHeader.push([
        stu.roll_number || 'N/A',
        stu.full_name,
        stu.email,
        stuRecs.length,
        present,
        late,
        absent,
        excused,
        pct.toFixed(2),
        stuRecs.length === 0 ? 'No Records' : pct >= Number(cls.attendance_threshold) ? 'Eligible' : 'Below Threshold',
      ]);
    }

    summaryHeader.push([]);
    summaryHeader.push([
      'CLASS TOTAL',
      `${students.length} Students`,
      '',
      totalRecordsAll,
      totalPresentAll,
      totalLateAll,
      totalAbsentAll,
      totalExcusedAll,
      calculateAttendancePercentage(
        totalPresentAll,
        totalLateAll,
        totalRecordsAll,
        totalExcusedAll
      ).toFixed(2),
      '',
    ]);

    const wsSummary = XLSX.utils.aoa_to_sheet(summaryHeader);
    wsSummary['!cols'] = [
      { wch: 16 },
      { wch: 26 },
      { wch: 28 },
      { wch: 14 },
      { wch: 14 },
      { wch: 12 },
      { wch: 14 },
      { wch: 14 },
      { wch: 24 },
      { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

    // Sheet 2: Date-by-Date Attendance Matrix
    const dateHeaders = sessionList.map((s) => `${s.attendance_date} (${s.marked_by_role === 'monitor' ? 'CR' : 'T'})`);
    const matrixRows: unknown[][] = [
      [`DATE-WISE ATTENDANCE MATRIX — ${cls.class_code} (${cls.subject_name})`],
      [],
      ['Roll Number', 'Student Name', ...dateHeaders, 'Attendance %'],
    ];

    for (const stu of students) {
      const stuRecs = records.filter((r) => r.student_id === stu.id);
      const present = stuRecs.filter((r) => r.status === 'present').length;
      const late = stuRecs.filter((r) => r.status === 'late').length;
      const excused = stuRecs.filter((r) => r.status === 'excused').length;
      const pct = calculateAttendancePercentage(present, late, stuRecs.length, excused);

      const rowStatuses = sessionList.map((s) => {
        const match = stuRecs.find((r) => r.session_id === s.id);
        return match ? match.status.toUpperCase() : '-';
      });

      matrixRows.push([stu.roll_number || 'N/A', stu.full_name, ...rowStatuses, `${pct.toFixed(2)}%`]);
    }

    const wsMatrix = XLSX.utils.aoa_to_sheet(matrixRows);
    wsMatrix['!cols'] = [
      { wch: 16 },
      { wch: 26 },
      ...sessionList.map(() => ({ wch: 16 })),
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsMatrix, 'Date Matrix');

    // Sheet 3: Session Logs
    const sessionRows: unknown[][] = [
      ['Attendance Date', 'Marked By Role', 'Review Status', 'Present', 'Late', 'Absent', 'Excused'],
    ];
    for (const s of sessionList) {
      const sRecs = records.filter((r) => r.session_id === s.id);
      sessionRows.push([
        s.attendance_date,
        s.marked_by_role.toUpperCase(),
        s.status.toUpperCase(),
        sRecs.filter((r) => r.status === 'present').length,
        sRecs.filter((r) => r.status === 'late').length,
        sRecs.filter((r) => r.status === 'absent').length,
        sRecs.filter((r) => r.status === 'excused').length,
      ]);
    }
    const wsSessions = XLSX.utils.aoa_to_sheet(sessionRows);
    wsSessions['!cols'] = [
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSessions, 'Sessions');

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const safeCode = cls.class_code.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `Attendance_${safeCode}_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

export default router;
