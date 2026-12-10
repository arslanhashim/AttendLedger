import crypto from 'node:crypto';

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceCounts {
  present: number;
  absent: number;
  late: number;
  excused: number;
  total: number;
}

/**
 * Exact specification formula:
 * Attendance Percentage = (Present + Late) / (Total Sessions - Excused Sessions) * 100
 * Displayed with two decimal places.
 */
export function calculateAttendancePercentage(
  present: number,
  late: number,
  totalSessions: number,
  excused: number
): number {
  const eligible = totalSessions - excused;
  if (eligible <= 0) {
    return 0;
  }
  const pct = ((present + late) / eligible) * 100;
  return Number(pct.toFixed(2));
}

export function summarizeRecords(records: Array<{ status: AttendanceStatus }>): AttendanceCounts {
  const counts: AttendanceCounts = {
    present: 0,
    absent: 0,
    late: 0,
    excused: 0,
    total: records.length,
  };

  for (const r of records) {
    if (r.status === 'present') counts.present += 1;
    else if (r.status === 'absent') counts.absent += 1;
    else if (r.status === 'late') counts.late += 1;
    else if (r.status === 'excused') counts.excused += 1;
  }

  return counts;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatRegisterDate(isoDate: string): { dateLabel: string; dayLabel: string } {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { dateLabel: isoDate, dayLabel: '' };
  }
  const dd = String(parsed.getUTCDate()).padStart(2, '0');
  const mmm = SHORT_MONTHS[parsed.getUTCMonth()];
  const yy = String(parsed.getUTCFullYear()).slice(-2);
  const dayLabel = SHORT_DAYS[parsed.getUTCDay()];
  return {
    dateLabel: `${dd}-${mmm}-${yy}`,
    dayLabel,
  };
}

export function getStatusShortCode(status: AttendanceStatus): 'P' | 'A' | 'L' | 'LV' {
  switch (status) {
    case 'present':
      return 'P';
    case 'absent':
      return 'A';
    case 'late':
      return 'L';
    case 'excused':
      return 'LV';
  }
}

export function compareStudentRegNo(
  a: { registration_number?: string | null; roll_number?: string | null; full_name?: string },
  b: { registration_number?: string | null; roll_number?: string | null; full_name?: string }
): number {
  const keyA = (a.registration_number || a.roll_number || a.full_name || '').trim();
  const keyB = (b.registration_number || b.roll_number || b.full_name || '').trim();
  return keyA.localeCompare(keyB, undefined, { numeric: true, sensitivity: 'base' });
}

export const INTERNAL_STUDENT_EMAIL_DOMAIN = 'student.attendledger.local';

export function buildInternalStudentEmail(rollNumber: string): string {
  const trimmed = rollNumber.trim().toLowerCase();
  const slug = trimmed.replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'student';
  const needsHash = slug !== trimmed;
  const suffix = needsHash
    ? `-${crypto.createHash('sha256').update(trimmed).digest('hex').slice(0, 6)}`
    : '';
  return `${slug}${suffix}@${INTERNAL_STUDENT_EMAIL_DOMAIN}`;
}

export function formatExportEmail(email?: string | null): string {
  if (!email || email.toLowerCase().endsWith(`@${INTERNAL_STUDENT_EMAIL_DOMAIN}`)) {
    return '—';
  }
  return email;
}
