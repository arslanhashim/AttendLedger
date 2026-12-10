import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { Skeleton } from '../../components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatDisplayDate } from '../../lib/utils';
import type { AttendanceHistoryRecord, AuditLogEntry, ClassItem } from '../../types';

export function StudentHistoryPage() {
  const [searchParams] = useSearchParams();
  const [classId, setClassId] = useState(searchParams.get('classId') || 'all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [month, setMonth] = useState('');
  const [auditRecordId, setAuditRecordId] = useState<string | null>(null);

  const { data: classesData } = useQuery({
    queryKey: ['classes', 'student'],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
  });

  const { data: historyData, isLoading } = useQuery({
    queryKey: ['history', 'student', classId, statusFilter, month],
    queryFn: () => {
      const params = new URLSearchParams();
      if (classId !== 'all') params.set('classId', classId);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (month) params.set('month', month);
      return apiFetch<{
        records: AttendanceHistoryRecord[];
        summary: {
          present: number;
          late: number;
          absent: number;
          excused: number;
          total: number;
          percentage: number;
        };
      }>(`/api/reports/history?${params.toString()}`);
    },
  });

  const { data: auditData, isLoading: loadingAudit } = useQuery({
    queryKey: ['audit', auditRecordId],
    queryFn: () =>
      apiFetch<{ logs: AuditLogEntry[] }>(`/api/attendance/records/${auditRecordId}/audit`),
    enabled: Boolean(auditRecordId),
  });

  const records = historyData?.records || [];
  const summary = historyData?.summary;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Attendance History</h1>
        <p className="text-sm text-muted-foreground">
          Read-only view of your personal attendance sessions across enrolled subjects.
        </p>
      </div>

      <Card>
        <CardContent className="pt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1">
            <Label className="text-xs">Subject / Class</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Subjects</SelectItem>
                {(classesData?.classes || []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.class_code} · {c.subject_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Month</Label>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Status</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="present">Present</SelectItem>
                <SelectItem value="absent">Absent</SelectItem>
                <SelectItem value="late">Late</SelectItem>
                <SelectItem value="excused">Excused</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {summary && (
        <div className="flex flex-wrap items-center gap-6 px-4 py-3 rounded-lg border border-border bg-card text-xs">
          <span>
            Sessions: <strong className="font-mono tabular-nums">{summary.total}</strong>
          </span>
          <span className="text-emerald-600 dark:text-emerald-400">
            Present: <strong className="font-mono tabular-nums">{summary.present}</strong>
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            Late: <strong className="font-mono tabular-nums">{summary.late}</strong>
          </span>
          <span className="text-destructive">
            Absent: <strong className="font-mono tabular-nums">{summary.absent}</strong>
          </span>
          <span className="text-muted-foreground">
            Excused: <strong className="font-mono tabular-nums">{summary.excused}</strong>
          </span>
          <span className="ml-auto font-semibold">
            Rate:{' '}
            <span className="font-mono tabular-nums text-primary">
              {summary.percentage.toFixed(2)}%
            </span>
          </span>
        </div>
      )}

      <Card>
        <CardContent className="pt-5">
          {isLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : records.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No attendance records match your filters.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Marked By</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Audit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.map((rec) => (
                  <TableRow key={rec.id}>
                    <TableCell className="font-mono text-xs whitespace-nowrap">
                      {formatDisplayDate(rec.attendance_sessions.attendance_date)}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {rec.classes?.class_code} · {rec.classes?.subject_name}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`text-xs font-semibold capitalize ${
                          rec.status === 'present'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : rec.status === 'absent'
                            ? 'text-destructive'
                            : rec.status === 'late'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-muted-foreground'
                        }`}
                      >
                        {rec.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {rec.attendance_sessions.profiles?.full_name || 'Instructor'} (
                      {rec.attendance_sessions.marked_by_role === 'monitor' ? 'Monitor' : 'Teacher'})
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                      {rec.attendance_sessions.notes || '-'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setAuditRecordId(rec.id)}
                      >
                        <History className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(auditRecordId)} onOpenChange={(open) => !open && setAuditRecordId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Audit History</DialogTitle>
            <DialogDescription>Timeline of any changes made to your attendance record.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-72 overflow-y-auto">
            {loadingAudit ? (
              <Skeleton className="h-20 w-full" />
            ) : (auditData?.logs || []).length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                No audit entries found.
              </p>
            ) : (
              (auditData?.logs || []).map((log) => (
                <div key={log.id} className="rounded-md border border-border p-3 text-xs space-y-1">
                  <div className="flex justify-between font-medium">
                    <span>
                      {log.old_status ? `${log.old_status} → ${log.new_status}` : log.new_status}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {formatDateTime(log.changed_at)}
                    </span>
                  </div>
                  {log.reason && <p className="text-muted-foreground">{log.reason}</p>}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
