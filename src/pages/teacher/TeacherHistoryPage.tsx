import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Edit2, Flag, History, ShieldAlert } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { AttendanceRegisterMatrix } from '../../components/AttendanceRegisterMatrix';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatDisplayDate } from '../../lib/utils';
import type {
  AttendanceHistoryRecord,
  AttendanceSession,
  AttendanceStatus,
  AuditLogEntry,
  ClassItem,
} from '../../types';

export function TeacherHistoryPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [classId, setClassId] = useState(searchParams.get('classId') || 'all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [markedByRole, setMarkedByRole] = useState('all');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [studentQuery, setStudentQuery] = useState('');

  const [editingRecord, setEditingRecord] = useState<AttendanceHistoryRecord | null>(null);
  const [editStatus, setEditStatus] = useState<AttendanceStatus>('present');
  const [editReason, setEditReason] = useState('');

  const [auditRecordId, setAuditRecordId] = useState<string | null>(null);

  const { data: classesData } = useQuery({
    queryKey: ['classes'],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
  });

  const { data: historyData, isLoading } = useQuery({
    queryKey: ['history', 'teacher', classId, statusFilter, markedByRole, month, startDate, endDate],
    queryFn: () => {
      const params = new URLSearchParams();
      if (classId !== 'all') params.set('classId', classId);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (markedByRole !== 'all') params.set('markedByRole', markedByRole);
      if (month) params.set('month', month);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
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

  const { data: sessionsData } = useQuery({
    queryKey: ['sessions', 'teacher', classId, markedByRole],
    queryFn: () => {
      const params = new URLSearchParams();
      if (classId !== 'all') params.set('classId', classId);
      if (markedByRole !== 'all') params.set('markedByRole', markedByRole);
      return apiFetch<{ sessions: AttendanceSession[] }>(
        `/api/attendance/sessions?${params.toString()}`
      );
    },
  });

  const { data: auditData, isLoading: loadingAudit } = useQuery({
    queryKey: ['audit', auditRecordId],
    queryFn: () =>
      apiFetch<{ logs: AuditLogEntry[] }>(`/api/attendance/records/${auditRecordId}/audit`),
    enabled: Boolean(auditRecordId),
  });

  const editMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/attendance/records/${editingRecord!.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editStatus,
          reason: editReason.trim() || 'Edited by teacher',
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success('Attendance record updated and logged in audit trail.');
      setEditingRecord(null);
      setEditReason('');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const reviewSessionMutation = useMutation({
    mutationFn: ({ sessionId, status }: { sessionId: string; status: 'approved' | 'flagged' | 'finalized' }) =>
      apiFetch(`/api/attendance/sessions/${sessionId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sessions'] });
      queryClient.invalidateQueries({ queryKey: ['history'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success('Session review status updated.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const filteredRecords = (historyData?.records || []).filter((r) => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (r.profiles?.full_name || '').toLowerCase().includes(q) ||
      (r.profiles?.roll_number || '').toLowerCase().includes(q)
    );
  });

  const summary = historyData?.summary;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Attendance History & Audit Trail</h1>
        <p className="text-sm text-muted-foreground">
          Filter records by class, student, date range, month, or marker role. Edit individual statuses with full audit logging.
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Class</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger>
                <SelectValue placeholder="All Classes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Classes</SelectItem>
                {(classesData?.classes || []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.class_code} · {c.subject_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Student Search</Label>
            <Input
              placeholder="Name or Roll No."
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.target.value)}
            />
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

          <div className="space-y-1">
            <Label className="text-xs">Marked By</Label>
            <Select value={markedByRole} onValueChange={setMarkedByRole}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Teacher & Monitor</SelectItem>
                <SelectItem value="teacher">Teacher Only</SelectItem>
                <SelectItem value="monitor">Class Monitor Only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Month</Label>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Date Range</Label>
            <div className="flex gap-1">
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                title="Start date"
              />
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                title="End date"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary Strip */}
      {summary && (
        <div className="flex flex-wrap items-center gap-6 px-4 py-3 rounded-lg border border-border bg-card text-xs">
          <span>
            Records: <strong className="font-mono tabular-nums">{summary.total}</strong>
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
            Attendance Rate:{' '}
            <span className="font-mono tabular-nums text-primary">
              {summary.percentage.toFixed(2)}%
            </span>
          </span>
        </div>
      )}

      <Tabs defaultValue="register">
        <TabsList>
          <TabsTrigger value="register">Attendance Register (Sheet View)</TabsTrigger>
          <TabsTrigger value="records">Student Records ({filteredRecords.length})</TabsTrigger>
          <TabsTrigger value="sessions">
            Sessions & Monitor Review ({(sessionsData?.sessions || []).length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="register">
          <Card>
            <CardContent className="pt-5">
              {classId === 'all' ? (
                (classesData?.classes || []).length > 0 ? (
                  <AttendanceRegisterMatrix
                    classId={classesData!.classes[0].id}
                    month={month || undefined}
                    startDate={startDate || undefined}
                    endDate={endDate || undefined}
                    reportType={month ? 'monthly' : startDate && endDate ? 'custom' : 'complete'}
                  />
                ) : (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    Create a class first to view its attendance register.
                  </div>
                )
              ) : (
                <AttendanceRegisterMatrix
                  classId={classId}
                  month={month || undefined}
                  startDate={startDate || undefined}
                  endDate={endDate || undefined}
                  reportType={month ? 'monthly' : startDate && endDate ? 'custom' : 'complete'}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="records">
          <Card>
            <CardContent className="pt-5">
              {isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : filteredRecords.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No attendance records found for these filters.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Roll No.</TableHead>
                      <TableHead>Student</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Marked By</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRecords.map((rec) => (
                      <TableRow key={rec.id}>
                        <TableCell className="font-mono text-xs whitespace-nowrap">
                          {formatDisplayDate(rec.attendance_sessions.attendance_date)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {rec.classes?.class_code} · {rec.classes?.subject_name}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {rec.profiles?.roll_number || 'N/A'}
                        </TableCell>
                        <TableCell className="font-medium">{rec.profiles?.full_name}</TableCell>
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
                          {rec.attendance_sessions.profiles?.full_name || 'User'} (
                          {rec.attendance_sessions.marked_by_role === 'monitor' ? 'Monitor' : 'Teacher'})
                        </TableCell>
                        <TableCell className="text-right space-x-1 whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingRecord(rec);
                              setEditStatus(rec.status);
                            }}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setAuditRecordId(rec.id)}
                          >
                            <History className="h-3.5 w-3.5" />
                            Audit
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sessions">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Attendance Sessions</CardTitle>
              <CardDescription>
                Approve, flag, or finalize attendance sessions marked by Class Monitors.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {(sessionsData?.sessions || []).length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  No sessions found.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Marked By</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Present / Total</TableHead>
                      <TableHead className="text-right">Review Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(sessionsData?.sessions || []).map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs">
                          {formatDisplayDate(s.attendance_date)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {s.classes?.class_code} · {s.classes?.subject_name}
                        </TableCell>
                        <TableCell className="text-xs">
                          {s.profiles?.full_name} ({s.marked_by_role})
                        </TableCell>
                        <TableCell>
                          <span
                            className={`text-xs font-medium capitalize ${
                              s.status === 'pending_review'
                                ? 'text-amber-600 dark:text-amber-400'
                                : s.status === 'flagged'
                                ? 'text-destructive'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {s.status.replace('_', ' ')}
                          </span>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-xs">
                          {(s.counts?.present || 0) + (s.counts?.late || 0)} / {s.counts?.total || 0}
                        </TableCell>
                        <TableCell className="text-right space-x-1 whitespace-nowrap">
                          {s.status !== 'finalized' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                reviewSessionMutation.mutate({
                                  sessionId: s.id,
                                  status: 'approved',
                                })
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </Button>
                          )}
                          {s.status !== 'flagged' && s.marked_by_role === 'monitor' && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                reviewSessionMutation.mutate({
                                  sessionId: s.id,
                                  status: 'flagged',
                                })
                              }
                            >
                              <Flag className="h-3.5 w-3.5" />
                              Flag
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Edit Record Dialog */}
      <Dialog
        open={Boolean(editingRecord)}
        onOpenChange={(open) => !open && setEditingRecord(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Attendance Record</DialogTitle>
            <DialogDescription>
              {editingRecord?.profiles?.full_name} ({editingRecord?.profiles?.roll_number}) ·{' '}
              {editingRecord?.attendance_sessions.attendance_date}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>New Attendance Status</Label>
              <Select
                value={editStatus}
                onValueChange={(v) => setEditStatus(v as AttendanceStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="present">Present</SelectItem>
                  <SelectItem value="absent">Absent</SelectItem>
                  <SelectItem value="late">Late</SelectItem>
                  <SelectItem value="excused">Excused</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-reason">Audit Reason</Label>
              <Input
                id="edit-reason"
                placeholder="e.g., Medical note submitted"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingRecord(null)}>
              Cancel
            </Button>
            <Button onClick={() => editMutation.mutate()} disabled={editMutation.isPending}>
              {editMutation.isPending ? 'Updating...' : 'Save & Log Change'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Audit History Dialog */}
      <Dialog open={Boolean(auditRecordId)} onOpenChange={(open) => !open && setAuditRecordId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-primary" />
              Attendance Audit History
            </DialogTitle>
            <DialogDescription>
              Immutable history of status changes for this attendance record.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {loadingAudit ? (
              <Skeleton className="h-24 w-full" />
            ) : (auditData?.logs || []).length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                No audit entries recorded yet.
              </p>
            ) : (
              (auditData?.logs || []).map((log) => (
                <div
                  key={log.id}
                  className="rounded-md border border-border p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>
                      {log.old_status ? `${log.old_status} → ${log.new_status}` : `Initial: ${log.new_status}`}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {formatDateTime(log.changed_at)}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    Changed by {log.profiles?.full_name || 'User'} ({log.profiles?.role})
                    {log.reason ? ` · ${log.reason}` : ''}
                  </p>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
