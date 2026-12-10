import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, Download, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { apiDownloadBlob, apiFetch } from '../lib/api';
import type {
  AttendanceMatrixResponse,
  AttendanceMatrixRow,
  AttendanceMatrixSession,
  AttendanceStatus,
} from '../types';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Skeleton } from './ui/skeleton';

interface AttendanceRegisterMatrixProps {
  classId: string;
  reportType?: 'daily' | 'monthly' | 'student' | 'complete' | 'custom' | 'semester';
  studentId?: string;
  date?: string;
  month?: string;
  startDate?: string;
  endDate?: string;
  title?: string;
  subtitle?: string;
  showExportButton?: boolean;
}

const STATUS_BADGE: Record<
  AttendanceStatus,
  { code: 'P' | 'A' | 'L' | 'LV'; label: string; cellCls: string }
> = {
  present: {
    code: 'P',
    label: 'Present',
    cellCls:
      'bg-[#C6EFCE] text-[#006100] dark:bg-emerald-950/80 dark:text-emerald-300 font-bold',
  },
  absent: {
    code: 'A',
    label: 'Absent',
    cellCls:
      'bg-[#FFC7CE] text-[#9C0006] dark:bg-red-950/80 dark:text-red-300 font-bold',
  },
  late: {
    code: 'L',
    label: 'Late',
    cellCls:
      'bg-[#FFEB9C] text-[#9C6500] dark:bg-amber-950/80 dark:text-amber-300 font-bold',
  },
  excused: {
    code: 'LV',
    label: 'Leave / Excused',
    cellCls:
      'bg-[#D9E1F2] text-[#1F4E78] dark:bg-indigo-950/80 dark:text-indigo-300 font-bold',
  },
};

export function AttendanceRegisterMatrix({
  classId,
  reportType = 'complete',
  studentId,
  date,
  month,
  startDate,
  endDate,
  title,
  subtitle,
  showExportButton = true,
}: AttendanceRegisterMatrixProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [downloading, setDownloading] = useState(false);

  const [editingCell, setEditingCell] = useState<{
    row: AttendanceMatrixRow;
    session: AttendanceMatrixSession;
    currentStatus: AttendanceStatus | null;
  } | null>(null);
  const [nextStatus, setNextStatus] = useState<AttendanceStatus>('present');
  const [editReason, setEditReason] = useState('');

  const queryParams = useMemo(() => {
    const params = new URLSearchParams({ classId, reportType });
    if (reportType === 'student' && studentId) params.set('studentId', studentId);
    if (reportType === 'daily' && date) params.set('date', date);
    if (reportType === 'monthly' && month) params.set('month', month);
    if (reportType === 'custom' && startDate && endDate) {
      params.set('startDate', startDate);
      params.set('endDate', endDate);
    }
    return params.toString();
  }, [classId, reportType, studentId, date, month, startDate, endDate]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['attendance-matrix', queryParams],
    queryFn: () => apiFetch<AttendanceMatrixResponse>(`/api/reports/matrix?${queryParams}`),
    enabled: Boolean(classId),
  });

  const updateCellMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/attendance/cell', {
        method: 'PATCH',
        body: JSON.stringify({
          session_id: editingCell!.session.id,
          student_id: editingCell!.row.studentId,
          status: nextStatus,
          reason: editReason.trim() || 'Updated from attendance register',
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['attendance-matrix'] });
      queryClient.invalidateQueries({ queryKey: ['class-detail', classId] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success('Attendance cell updated and logged.');
      setEditingCell(null);
      setEditReason('');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleDownloadExcel = async () => {
    setDownloading(true);
    try {
      const safeCode = (data?.classInfo.class_code || 'Class').replace(/[^a-zA-Z0-9_-]/g, '_');
      await apiDownloadBlob(
        `/api/exports/excel?${queryParams}`,
        `Attendance_${safeCode}_${reportType}_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      toast.success('Formatted Excel register downloaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Excel export failed.');
    } finally {
      setDownloading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data?.rows || [];
    if (!q) return list;
    return list.filter(
      (r) =>
        r.studentName.toLowerCase().includes(q) ||
        r.regNo.toLowerCase().includes(q) ||
        (r.rollNumber || '').toLowerCase().includes(q)
    );
  }, [data?.rows, search]);

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-destructive">
        {(error as Error).message}
      </div>
    );
  }

  if (!data) return null;

  const { classInfo, sessions, canEdit } = data;
  // Pad to minimum 8 visual columns on screen (except single-day report) to mirror university register sheet
  const minDateSlots = reportType === 'daily' ? Math.max(sessions.length, 1) : Math.max(sessions.length, 8);
  const emptySlots = Math.max(0, minDateSlots - sessions.length);

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-foreground">
            {title || `${classInfo.subject_name} (${classInfo.class_code}) — Attendance Register`}
          </h3>
          <p className="text-xs text-muted-foreground">
            {subtitle ||
              `${classInfo.class_name} · Section ${classInfo.section} · ${classInfo.semester} ${classInfo.academic_year} · ${sessions.length} session(s) · ${data.rows.length} student(s)`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <Input
              placeholder="Search name or Reg. No..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-8 w-52 text-xs"
            />
          </div>
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/teacher/attendance?classId=${classId}`)}
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              Mark New Date
            </Button>
          )}
          {showExportButton && (
            <Button size="sm" onClick={handleDownloadExcel} disabled={downloading}>
              <Download className="h-3.5 w-3.5" />
              {downloading ? 'Exporting...' : 'Download Excel (.xlsx)'}
            </Button>
          )}
        </div>
      </div>

      {/* Color Legend */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Legend:</span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex h-5 w-6 items-center justify-center rounded-xs border border-border bg-[#C6EFCE] text-[#006100] font-bold">
            P
          </span>
          Present
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex h-5 w-6 items-center justify-center rounded-xs border border-border bg-[#FFC7CE] text-[#9C0006] font-bold">
            A
          </span>
          Absent
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex h-5 w-6 items-center justify-center rounded-xs border border-border bg-[#FFEB9C] text-[#9C6500] font-bold">
            L
          </span>
          Late
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex h-5 w-6 items-center justify-center rounded-xs border border-border bg-[#D9E1F2] text-[#1F4E78] font-bold">
            LV
          </span>
          Leave (Excused)
        </span>
        {canEdit && (
          <span className="ml-auto text-[11px] italic">
            Tip: Click any date mark cell to edit status, or click a date header to open that session.
          </span>
        )}
      </div>

      {/* Register Matrix Table */}
      {data.rows.length === 0 ? (
        <div className="rounded-lg border border-border bg-card py-12 text-center text-sm text-muted-foreground">
          No enrolled students found for this class.
        </div>
      ) : (
        <div className="rounded-lg border border-slate-300 dark:border-slate-700 overflow-x-auto bg-white dark:bg-slate-950 shadow-xs">
          <table className="w-max min-w-full border-collapse text-xs">
            <thead>
              {/* Row 1: Top Navy Header */}
              <tr className="bg-[#1B365D] text-white">
                <th
                  rowSpan={3}
                  className="sticky left-0 z-20 bg-[#1B365D] border border-slate-600 px-2 py-2 text-center font-bold w-11 min-w-11"
                >
                  S#
                </th>
                <th
                  rowSpan={3}
                  className="sticky left-11 z-20 bg-[#1B365D] border border-slate-600 px-3 py-2 text-left font-bold w-32 min-w-32"
                >
                  Reg. No.
                </th>
                <th
                  rowSpan={3}
                  className="sticky left-[172px] z-20 bg-[#1B365D] border border-slate-600 px-3 py-2 text-left font-bold w-48 min-w-48 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.25)]"
                >
                  Student Name
                </th>
                <th
                  colSpan={minDateSlots}
                  className="border border-slate-600 px-3 py-1.5 text-center font-bold tracking-wide"
                >
                  CLASS DATE and DAY
                </th>
                <th
                  rowSpan={3}
                  className="border border-slate-600 px-2.5 py-2 text-center font-bold w-16 min-w-16"
                >
                  Present
                </th>
                <th
                  rowSpan={3}
                  className="border border-slate-600 px-2.5 py-2 text-center font-bold w-16 min-w-16"
                >
                  Absent
                </th>
                <th
                  rowSpan={3}
                  className="border border-slate-600 px-2.5 py-2 text-center font-bold w-16 min-w-16"
                >
                  Leave
                </th>
                <th
                  rowSpan={3}
                  className="border border-slate-600 px-2.5 py-2 text-center font-bold w-14 min-w-14"
                >
                  Late
                </th>
                <th
                  rowSpan={3}
                  className="border border-slate-600 px-2.5 py-2 text-center font-bold w-16 min-w-16"
                >
                  %
                </th>
              </tr>

              {/* Row 2: Yellow Vertical Date Cells */}
              <tr className="bg-[#FFF2CC] dark:bg-amber-950/50">
                {sessions.map((s) => (
                  <th
                    key={s.id}
                    className="border border-slate-400 dark:border-slate-700 p-0.5 w-9 min-w-9 h-20 align-middle"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (canEdit) {
                          navigate(`/teacher/attendance?classId=${classId}&date=${s.attendance_date}`);
                        }
                      }}
                      title={`${s.attendance_date} (${s.dayLabel}) · Marked by ${s.marked_by_role}`}
                      className={`w-full h-full flex items-center justify-center font-mono text-[11px] font-bold text-blue-700 dark:text-amber-200 ${
                        canEdit ? 'hover:bg-amber-200/70 dark:hover:bg-amber-900/60 cursor-pointer' : ''
                      }`}
                    >
                      <span className="[writing-mode:vertical-rl] rotate-180 whitespace-nowrap">
                        {s.dateLabel}
                      </span>
                    </button>
                  </th>
                ))}
                {Array.from({ length: emptySlots }).map((_, idx) => (
                  <th
                    key={`empty-date-${idx}`}
                    className="border border-slate-400 dark:border-slate-700 w-9 min-w-9 h-20 bg-[#FFF2CC] dark:bg-amber-950/35"
                  />
                ))}
              </tr>

              {/* Row 3: Navy Day-of-Week Row */}
              <tr className="bg-[#1B365D] text-white">
                {sessions.map((s) => (
                  <th
                    key={`day-${s.id}`}
                    className="border border-slate-600 px-1 py-1 text-center font-semibold text-[11px]"
                  >
                    {s.dayLabel}
                  </th>
                ))}
                {Array.from({ length: emptySlots }).map((_, idx) => (
                  <th
                    key={`empty-day-${idx}`}
                    className="border border-slate-600 px-1 py-1 text-center text-[11px]"
                  />
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredRows.map((row) => (
                <tr
                  key={row.studentId}
                  className="hover:brightness-[0.98] dark:hover:brightness-110 transition-all"
                >
                  <td className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {row.serialNumber}
                  </td>
                  <td className="sticky left-11 z-10 bg-[#FFF2CC] dark:bg-amber-950/30 border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {row.regNo}
                  </td>
                  <td className="sticky left-[172px] z-10 bg-[#FFF2CC] dark:bg-amber-950/30 border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]">
                    {row.studentName}
                  </td>

                  {sessions.map((s) => {
                    const mark = row.marks[s.id];
                    const badge = mark ? STATUS_BADGE[mark.status] : null;
                    return (
                      <td
                        key={`${row.studentId}-${s.id}`}
                        className={`border border-slate-300 dark:border-slate-700 p-0 text-center w-9 min-w-9 ${
                          badge ? badge.cellCls : 'bg-white dark:bg-slate-950 text-slate-400'
                        }`}
                      >
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCell({
                                row,
                                session: s,
                                currentStatus: mark?.status || null,
                              });
                              setNextStatus(mark?.status || 'present');
                              setEditReason('');
                            }}
                            title={`${row.studentName} · ${s.dateLabel}: ${
                              badge ? badge.label : 'Not marked'
                            } (click to edit)`}
                            className="w-full h-8 flex items-center justify-center cursor-pointer hover:ring-2 hover:ring-inset hover:ring-primary/70"
                          >
                            {badge ? badge.code : '–'}
                          </button>
                        ) : (
                          <div className="w-full h-8 flex items-center justify-center">
                            {badge ? badge.code : '–'}
                          </div>
                        )}
                      </td>
                    );
                  })}

                  {Array.from({ length: emptySlots }).map((_, idx) => (
                    <td
                      key={`empty-cell-${row.studentId}-${idx}`}
                      className="border border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 w-9 min-w-9 h-8"
                    />
                  ))}

                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-mono tabular-nums bg-white dark:bg-slate-950 font-semibold">
                    {row.presentCount}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-mono tabular-nums bg-white dark:bg-slate-950 font-semibold">
                    {row.absentCount}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-mono tabular-nums bg-white dark:bg-slate-950">
                    {row.leaveCount}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-mono tabular-nums bg-white dark:bg-slate-950">
                    {row.lateCount}
                  </td>
                  <td
                    className={`border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-mono font-bold tabular-nums ${
                      row.totalMarked === 0
                        ? 'bg-slate-50 dark:bg-slate-900 text-muted-foreground'
                        : row.belowThreshold
                        ? 'bg-[#FFC7CE] text-[#9C0006] dark:bg-red-950/80 dark:text-red-300'
                        : 'bg-[#C6EFCE] text-[#006100] dark:bg-emerald-950/80 dark:text-emerald-300'
                    }`}
                  >
                    {row.percentage.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Quick Cell Edit Dialog */}
      <Dialog
        open={Boolean(editingCell)}
        onOpenChange={(open) => !open && setEditingCell(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Attendance Mark</DialogTitle>
            <DialogDescription>
              {editingCell?.row.studentName} ({editingCell?.row.regNo}) ·{' '}
              {editingCell?.session.dateLabel} ({editingCell?.session.dayLabel})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['present', 'absent', 'late', 'excused'] as AttendanceStatus[]).map((st) => {
                const info = STATUS_BADGE[st];
                const selected = nextStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setNextStatus(st)}
                    className={`rounded-md border px-3 py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                      selected
                        ? `${info.cellCls} ring-2 ring-primary border-primary`
                        : 'border-border bg-card text-foreground hover:bg-secondary'
                    }`}
                  >
                    <div className="text-sm font-bold">{info.code}</div>
                    <div className="text-[11px] font-normal mt-0.5">{info.label}</div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cell-edit-reason">Audit Note (optional)</Label>
              <Input
                id="cell-edit-reason"
                placeholder="e.g., Medical leave approved"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingCell(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => updateCellMutation.mutate()}
              disabled={updateCellMutation.isPending}
            >
              {updateCellMutation.isPending ? 'Saving...' : 'Save Mark'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
