import { clsx, type ClassValue } from 'clsx';
import { format, parseISO } from 'date-fns';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Exact specification formula:
 * Attendance Percentage = (Present + Late) / (Total Sessions - Excused Sessions) * 100
 */
export function calculateAttendancePercentage(
  present: number,
  late: number,
  totalSessions: number,
  excused: number
): number {
  const eligible = totalSessions - excused;
  if (eligible <= 0) return 0;
  return Number((((present + late) / eligible) * 100).toFixed(2));
}

export function formatDisplayDate(dateStr: string): string {
  try {
    return format(parseISO(dateStr), 'MMM dd, yyyy');
  } catch {
    return dateStr;
  }
}

export function formatDateTime(dateStr: string): string {
  try {
    return format(new Date(dateStr), 'MMM dd, yyyy HH:mm');
  } catch {
    return dateStr;
  }
}

export function todayIsoDate(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

export function formatDisplayEmail(email?: string | null): string {
  if (!email || email.toLowerCase().endsWith('@student.attendledger.local')) {
    return '—';
  }
  return email;
}
