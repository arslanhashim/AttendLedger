import { Router } from 'express';
import ExcelJS from 'exceljs';
import { getSupabaseAdmin } from '../config/supabase.ts';
import { requireAuth, requireTeacher, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  calculateAttendancePercentage,
  compareStudentRegNo,
  formatExportEmail,
  formatRegisterDate,
  getStatusShortCode,
  type AttendanceStatus,
} from '../utils/attendance.ts';

const router = Router();

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF94A3B8' } },
  left: { style: 'thin', color: { argb: 'FF94A3B8' } },
  bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
  right: { style: 'thin', color: { argb: 'FF94A3B8' } },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF334155' } },
  left: { style: 'thin', color: { argb: 'FF334155' } },
  bottom: { style: 'thin', color: { argb: 'FF334155' } },
  right: { style: 'thin', color: { argb: 'FF334155' } },
};

function colLetter(colNum: number): string {
  let num = colNum;
  let letter = '';
  while (num > 0) {
    const rem = (num - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    num = Math.floor((num - 1) / 26);
  }
  return letter;
}

function getStatusCellStyle(code: 'P' | 'A' | 'L' | 'LV' | ''): {
  fillArgb: string;
  fontArgb: string;
  bold: boolean;
} {
  switch (code) {
    case 'P':
      return { fillArgb: 'FFC6EFCE', fontArgb: 'FF006100', bold: true };
    case 'A':
      return { fillArgb: 'FFFFC7CE', fontArgb: 'FF9C0006', bold: true };
    case 'L':
      return { fillArgb: 'FFFFEB9C', fontArgb: 'FF9C6500', bold: true };
    case 'LV':
      return { fillArgb: 'FFD9E1F2', fontArgb: 'FF1F4E78', bold: true };
    default:
      return { fillArgb: 'FFFFFFFF', fontArgb: 'FF64748B', bold: false };
  }
}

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
        profiles!enrollments_student_id_fkey ( id, full_name, roll_number, registration_number, email )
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

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'AttendLedger Smart Classroom Attendance';
    workbook.created = new Date();

    // =========================================================================
    // SHEET 1: "Attendance" (University Register Matrix matching reference layout)
    // =========================================================================
    const ws = workbook.addWorksheet('Attendance', {
      views: [{ state: 'frozen', xSplit: 3, ySplit: 4, showGridLines: true }],
      pageSetup: {
        orientation: 'landscape',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });

    const minDateCols = reportType === 'daily' ? Math.max(sessionList.length, 1) : Math.max(sessionList.length, 10);
    const firstDateColIdx = 4;
    const lastDateColIdx = firstDateColIdx + minDateCols - 1;
    const presentColIdx = lastDateColIdx + 1;
    const absentColIdx = lastDateColIdx + 2;
    const leaveColIdx = lastDateColIdx + 3;
    const lateColIdx = lastDateColIdx + 4;
    const pctColIdx = lastDateColIdx + 5;
    const totalCols = pctColIdx;

    const firstDateLetter = colLetter(firstDateColIdx);
    const lastDateLetter = colLetter(lastDateColIdx);
    const pLetter = colLetter(presentColIdx);
    const aLetter = colLetter(absentColIdx);
    const lLetter = colLetter(lateColIdx);

    // Row 1: Class & Legend info bar
    ws.mergeCells(1, 1, 1, totalCols);
    const infoCell = ws.getCell(1, 1);
    infoCell.value = `HOW TO USE: P = Present | A = Absent | L = Late | LV = Leave / Excused   ·   ${cls.class_code} — ${cls.subject_name} (${cls.class_name}, Sec ${cls.section}) · ${cls.semester} ${cls.academic_year} · Threshold ${cls.attendance_threshold}%`;
    infoCell.font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF1E293B' } };
    infoCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    infoCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(1).height = 22;

    // Header Row 2-4
    ws.getRow(2).height = 22;
    ws.getRow(3).height = 68;
    ws.getRow(4).height = 22;

    const applyNavyHeader = (cell: ExcelJS.Cell, text: string, size = 10) => {
      cell.value = text;
      cell.font = { name: 'Arial', size, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B365D' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = HEADER_BORDER;
    };

    // Left fixed headers merged across rows 2..4
    ws.mergeCells(2, 1, 4, 1);
    applyNavyHeader(ws.getCell(2, 1), 'S#');
    ws.mergeCells(2, 2, 4, 2);
    applyNavyHeader(ws.getCell(2, 2), 'Reg. No.');
    ws.mergeCells(2, 3, 4, 3);
    applyNavyHeader(ws.getCell(2, 3), 'Student Name');

    // Middle header row 2 spanning all date columns
    ws.mergeCells(2, firstDateColIdx, 2, lastDateColIdx);
    applyNavyHeader(ws.getCell(2, firstDateColIdx), 'CLASS DATE and DAY', 10);

    // Date & Day columns (Rows 3 & 4)
    for (let i = 0; i < minDateCols; i++) {
      const colIdx = firstDateColIdx + i;
      const session = sessionList[i];
      const dateCell = ws.getCell(3, colIdx);
      const dayCell = ws.getCell(4, colIdx);

      if (session) {
        const { dateLabel, dayLabel } = formatRegisterDate(session.attendance_date);
        dateCell.value = dateLabel;
        dayCell.value = dayLabel;
      } else {
        dateCell.value = '';
        dayCell.value = '';
      }

      dateCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF1D4ED8' } };
      dateCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
      dateCell.alignment = {
        vertical: 'middle',
        horizontal: 'center',
        textRotation: 90,
      };
      dateCell.border = HEADER_BORDER;

      dayCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
      dayCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B365D' } };
      dayCell.alignment = { vertical: 'middle', horizontal: 'center' };
      dayCell.border = HEADER_BORDER;
    }

    // Ensure borders apply across merged header ranges cleanly
    for (let r = 2; r <= 4; r++) {
      for (let c = 1; c <= totalCols; c++) {
        ws.getCell(r, c).border = HEADER_BORDER;
      }
    }

    // Right summary headers merged across rows 2..4
    const summaryHeaders: Array<{ col: number; title: string }> = [
      { col: presentColIdx, title: 'Present' },
      { col: absentColIdx, title: 'Absent' },
      { col: leaveColIdx, title: 'Leave' },
      { col: lateColIdx, title: 'Late' },
      { col: pctColIdx, title: 'Attendance %' },
    ];
    for (const h of summaryHeaders) {
      ws.mergeCells(2, h.col, 4, h.col);
      applyNavyHeader(ws.getCell(2, h.col), h.title, 10);
    }

    // Student rows starting at Row 5
    const threshold = Number(cls.attendance_threshold || 75);
    let totalPresentAll = 0;
    let totalAbsentAll = 0;
    let totalLeaveAll = 0;
    let totalLateAll = 0;
    let totalRecordsAll = 0;

    students.forEach((stu, idx) => {
      const rowNum = 5 + idx;
      const row = ws.getRow(rowNum);
      row.height = 21;

      const stuRecs = records.filter((r) => r.student_id === stu.id);
      const present = stuRecs.filter((r) => r.status === 'present').length;
      const absent = stuRecs.filter((r) => r.status === 'absent').length;
      const leave = stuRecs.filter((r) => r.status === 'excused').length;
      const late = stuRecs.filter((r) => r.status === 'late').length;
      const pct = calculateAttendancePercentage(present, late, stuRecs.length, leave);

      totalPresentAll += present;
      totalAbsentAll += absent;
      totalLeaveAll += leave;
      totalLateAll += late;
      totalRecordsAll += stuRecs.length;

      // S#
      const serialCell = row.getCell(1);
      serialCell.value = idx + 1;
      serialCell.font = { name: 'Arial', size: 10, color: { argb: 'FF1E293B' } };
      serialCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      serialCell.alignment = { vertical: 'middle', horizontal: 'center' };
      serialCell.border = THIN_BORDER;

      // Reg. No.
      const regCell = row.getCell(2);
      regCell.value = stu.registration_number || stu.roll_number || 'N/A';
      regCell.font = { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } };
      regCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
      regCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      regCell.border = THIN_BORDER;

      // Student Name
      const nameCell = row.getCell(3);
      nameCell.value = stu.full_name;
      nameCell.font = { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } };
      nameCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
      nameCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      nameCell.border = THIN_BORDER;

      // Date marks
      for (let i = 0; i < minDateCols; i++) {
        const colIdx = firstDateColIdx + i;
        const cell = row.getCell(colIdx);
        const session = sessionList[i];
        const match = session ? stuRecs.find((r) => r.session_id === session.id) : undefined;
        const code = match ? getStatusShortCode(match.status) : '';
        const style = getStatusCellStyle(code);

        cell.value = code;
        cell.font = { name: 'Arial', size: 10, bold: style.bold, color: { argb: style.fontArgb } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: session ? style.fillArgb : 'FFF8FAFC' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = THIN_BORDER;
      }

      // Summary count formulas + cached results
      const range = `${firstDateLetter}${rowNum}:${lastDateLetter}${rowNum}`;
      const setCountCell = (colIdx: number, code: string, fallback: number) => {
        const c = row.getCell(colIdx);
        c.value = { formula: `COUNTIF(${range},"${code}")`, result: fallback };
        c.font = { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = THIN_BORDER;
      };

      setCountCell(presentColIdx, 'P', present);
      setCountCell(absentColIdx, 'A', absent);
      setCountCell(leaveColIdx, 'LV', leave);
      setCountCell(lateColIdx, 'L', late);

      // Attendance %
      const pctCell = row.getCell(pctColIdx);
      const pctFormula = `IF((${pLetter}${rowNum}+${aLetter}${rowNum}+${lLetter}${rowNum})=0,0,ROUND((${pLetter}${rowNum}+${lLetter}${rowNum})/(${pLetter}${rowNum}+${aLetter}${rowNum}+${lLetter}${rowNum})*100,1))`;
      pctCell.value = { formula: pctFormula, result: Number(pct.toFixed(1)) };
      pctCell.numFmt = '0.0"%"';
      const below = stuRecs.length > 0 && pct < threshold;
      pctCell.font = {
        name: 'Arial',
        size: 10,
        bold: true,
        color: {
          argb: stuRecs.length === 0 ? 'FF64748B' : below ? 'FF9C0006' : 'FF006100',
        },
      };
      pctCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: {
          argb: stuRecs.length === 0 ? 'FFF8FAFC' : below ? 'FFFFC7CE' : 'FFC6EFCE',
        },
      };
      pctCell.alignment = { vertical: 'middle', horizontal: 'center' };
      pctCell.border = THIN_BORDER;
    });

    // Bottom Class Totals row
    if (students.length > 0) {
      const totalRowNum = 5 + students.length;
      const totalRow = ws.getRow(totalRowNum);
      totalRow.height = 22;

      ws.mergeCells(totalRowNum, 1, totalRowNum, 3);
      const totalLabel = totalRow.getCell(1);
      totalLabel.value = `CLASS TOTAL (${students.length} Students · ${sessionList.length} Sessions)`;
      totalLabel.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      totalLabel.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      totalLabel.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

      for (let c = 1; c <= lastDateColIdx; c++) {
        const cell = totalRow.getCell(c);
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        cell.border = HEADER_BORDER;
      }

      const firstDataRow = 5;
      const lastDataRow = 4 + students.length;
      const sumCols: Array<{ idx: number; val: number }> = [
        { idx: presentColIdx, val: totalPresentAll },
        { idx: absentColIdx, val: totalAbsentAll },
        { idx: leaveColIdx, val: totalLeaveAll },
        { idx: lateColIdx, val: totalLateAll },
      ];
      for (const sc of sumCols) {
        const letter = colLetter(sc.idx);
        const cell = totalRow.getCell(sc.idx);
        cell.value = { formula: `SUM(${letter}${firstDataRow}:${letter}${lastDataRow})`, result: sc.val };
        cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = HEADER_BORDER;
      }

      const overallPct = calculateAttendancePercentage(
        totalPresentAll,
        totalLateAll,
        totalRecordsAll,
        totalLeaveAll
      );
      const totalPctCell = totalRow.getCell(pctColIdx);
      totalPctCell.value = {
        formula: `IF((${pLetter}${totalRowNum}+${aLetter}${totalRowNum}+${lLetter}${totalRowNum})=0,0,ROUND((${pLetter}${totalRowNum}+${lLetter}${totalRowNum})/(${pLetter}${totalRowNum}+${aLetter}${totalRowNum}+${lLetter}${totalRowNum})*100,1))`,
        result: Number(overallPct.toFixed(1)),
      };
      totalPctCell.numFmt = '0.0"%"';
      totalPctCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      totalPctCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      totalPctCell.alignment = { vertical: 'middle', horizontal: 'center' };
      totalPctCell.border = HEADER_BORDER;
    }

    // Column widths
    ws.getColumn(1).width = 6;
    ws.getColumn(2).width = 18;
    ws.getColumn(3).width = 28;
    for (let i = 0; i < minDateCols; i++) {
      ws.getColumn(firstDateColIdx + i).width = 4.6;
    }
    ws.getColumn(presentColIdx).width = 10;
    ws.getColumn(absentColIdx).width = 10;
    ws.getColumn(leaveColIdx).width = 10;
    ws.getColumn(lateColIdx).width = 10;
    ws.getColumn(pctColIdx).width = 14;

    // =========================================================================
    // SHEET 2: "Summary" (Detailed eligibility & learner totals)
    // =========================================================================
    const wsSummary = workbook.addWorksheet('Summary', {
      views: [{ state: 'frozen', ySplit: 6 }],
    });
    wsSummary.addRow([`SMART CLASSROOM ATTENDANCE REPORT — ${reportType.toUpperCase()}`]);
    wsSummary.addRow([
      `Class: ${cls.class_name} | Subject: ${cls.subject_name} (${cls.class_code}) | Section: ${cls.section}`,
    ]);
    wsSummary.addRow([
      `Semester: ${cls.semester} | Academic Year: ${cls.academic_year} | Threshold: ${cls.attendance_threshold}%`,
    ]);
    wsSummary.addRow([`Generated At: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`]);
    wsSummary.addRow([]);

    wsSummary.getCell(1, 1).font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF1B365D' } };

    const sumHeaderRow = wsSummary.addRow([
      'S#',
      'Reg. No.',
      'Roll Number',
      'Student Name',
      'Email',
      'Total Sessions',
      'Present',
      'Late',
      'Absent',
      'Leave (Excused)',
      'Attendance %',
      'Eligibility Status',
    ]);
    sumHeaderRow.height = 24;
    sumHeaderRow.eachCell((cell) => {
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B365D' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = HEADER_BORDER;
    });

    students.forEach((stu, idx) => {
      const stuRecs = records.filter((r) => r.student_id === stu.id);
      const present = stuRecs.filter((r) => r.status === 'present').length;
      const late = stuRecs.filter((r) => r.status === 'late').length;
      const absent = stuRecs.filter((r) => r.status === 'absent').length;
      const leave = stuRecs.filter((r) => r.status === 'excused').length;
      const pct = calculateAttendancePercentage(present, late, stuRecs.length, leave);
      const statusLabel =
        stuRecs.length === 0 ? 'No Records' : pct >= threshold ? 'Eligible' : 'Below Threshold';

      const r = wsSummary.addRow([
        idx + 1,
        stu.registration_number || stu.roll_number || 'N/A',
        stu.roll_number || 'N/A',
        stu.full_name,
        formatExportEmail(stu.email),
        stuRecs.length,
        present,
        late,
        absent,
        leave,
        `${pct.toFixed(2)}%`,
        statusLabel,
      ]);
      r.height = 20;
      r.eachCell((cell, colNum) => {
        cell.font = { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } };
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNum === 4 || colNum === 5 ? 'left' : 'center',
        };
        if (colNum === 12 && stuRecs.length > 0) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: pct >= threshold ? 'FFC6EFCE' : 'FFFFC7CE' },
          };
          cell.font = {
            name: 'Arial',
            size: 10,
            bold: true,
            color: { argb: pct >= threshold ? 'FF006100' : 'FF9C0006' },
          };
        }
      });
    });

    wsSummary.columns = [
      { width: 6 },
      { width: 18 },
      { width: 16 },
      { width: 26 },
      { width: 28 },
      { width: 14 },
      { width: 11 },
      { width: 10 },
      { width: 11 },
      { width: 15 },
      { width: 14 },
      { width: 18 },
    ];

    // =========================================================================
    // SHEET 3: "Session Logs"
    // =========================================================================
    const wsSessions = workbook.addWorksheet('Session Logs', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    const logHeader = wsSessions.addRow([
      'Attendance Date',
      'Day',
      'Marked By Role',
      'Review Status',
      'Present',
      'Late',
      'Absent',
      'Leave (Excused)',
    ]);
    logHeader.height = 24;
    logHeader.eachCell((cell) => {
      cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1B365D' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = HEADER_BORDER;
    });

    for (const s of sessionList) {
      const sRecs = records.filter((r) => r.session_id === s.id);
      const { dateLabel, dayLabel } = formatRegisterDate(s.attendance_date);
      const row = wsSessions.addRow([
        dateLabel,
        dayLabel,
        s.marked_by_role.toUpperCase(),
        s.status.toUpperCase(),
        sRecs.filter((r) => r.status === 'present').length,
        sRecs.filter((r) => r.status === 'late').length,
        sRecs.filter((r) => r.status === 'absent').length,
        sRecs.filter((r) => r.status === 'excused').length,
      ]);
      row.height = 20;
      row.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = THIN_BORDER;
      });
    }

    wsSessions.columns = [
      { width: 16 },
      { width: 10 },
      { width: 16 },
      { width: 16 },
      { width: 12 },
      { width: 12 },
      { width: 12 },
      { width: 15 },
    ];

    const buffer = await workbook.xlsx.writeBuffer();
    const safeCode = cls.class_code.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `Attendance_${safeCode}_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    next(err);
  }
});

export default router;
