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
