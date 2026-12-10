import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, ShieldCheck, ShieldOff, UserCheck } from 'lucide-react';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { apiFetch } from '../../lib/api';
import { formatDateTime, todayIsoDate } from '../../lib/utils';
import type { AttendanceDelegation, ClassItem, EnrolledStudent } from '../../types';

interface MonitorRow {
  id: string;
  class_id: string;
  student_id: string;
  is_active: boolean;
  created_at: string;
  profiles?: { id: string; full_name: string; email: string; roll_number: string | null };
  classes?: {
    id: string;
    class_name: string;
    subject_name: string;
    class_code: string;
    section: string;
  };
}

export function TeacherMonitorsPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [selectedClassId, setSelectedClassId] = useState(searchParams.get('classId') || '');
  const [selectedStudentId, setSelectedStudentId] = useState('');

  // Delegation modal state
  const [delegationMonitor, setDelegationMonitor] = useState<MonitorRow | null>(null);
  const [delegationType, setDelegationType] = useState<'single_session' | 'scheduled'>('single_session');
  const [targetDate, setTargetDate] = useState(todayIsoDate());
  const [startTime, setStartTime] = useState(() => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [endTime, setEndTime] = useState(() => {
    const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });

  const { data: classesData } = useQuery({
    queryKey: ['classes'],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
  });

  const classes = classesData?.classes || [];

  useEffect(() => {
    if (!selectedClassId && classes.length > 0) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  const { data: classDetail } = useQuery({
    queryKey: ['class-detail', selectedClassId],
    queryFn: () =>
      apiFetch<{ students: EnrolledStudent[] }>(`/api/classes/${selectedClassId}`),
    enabled: Boolean(selectedClassId),
  });

  const { data: monitorData } = useQuery({
    queryKey: ['monitors'],
    queryFn: () =>
      apiFetch<{ monitors: MonitorRow[]; delegations: AttendanceDelegation[] }>('/api/monitors'),
  });

  const assignMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/monitors', {
        method: 'POST',
        body: JSON.stringify({
          class_id: selectedClassId,
          student_id: selectedStudentId,
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['monitors'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      toast.success('Class Monitor assigned.');
      setSelectedStudentId('');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/monitors/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['monitors'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      toast.success('Monitor removed and active delegations revoked.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createDelegationMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/delegations', {
        method: 'POST',
        body: JSON.stringify({
          class_id: delegationMonitor!.class_id,
          monitor_id: delegationMonitor!.student_id,
          delegation_type: delegationType,
          target_date: delegationType === 'single_session' ? targetDate : null,
          start_time: new Date(startTime).toISOString(),
          end_time: new Date(endTime).toISOString(),
        }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['monitors'] });
      toast.success('Monitor attendance delegation activated.');
      setDelegationMonitor(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deactivateDelegationMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/delegations/${id}/deactivate`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['monitors'] });
      toast.success('Delegation deactivated.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const activeMonitors = (monitorData?.monitors || []).filter((m) => m.is_active);
  const delegations = monitorData?.delegations || [];
  const enrolledStudents = classDetail?.students || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Class Monitors & Delegation</h1>
        <p className="text-sm text-muted-foreground">
          Appoint an enrolled student as Class Monitor (CR) and grant temporary or scheduled attendance-marking authorization.
        </p>
      </div>

      {/* Assign Monitor Card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-primary" />
            Appoint or Change Class Monitor
          </CardTitle>
          <CardDescription>
            One active monitor is permitted per class. Assigning a new monitor replaces the previous monitor for that class.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="space-y-1.5">
            <Label>Select Class</Label>
            <Select value={selectedClassId} onValueChange={setSelectedClassId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose class" />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.class_code} · {c.subject_name} (Sec {c.section})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Select Enrolled Student</Label>
            <Select value={selectedStudentId} onValueChange={setSelectedStudentId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose student" />
              </SelectTrigger>
              <SelectContent>
                {enrolledStudents.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.roll_number || 'N/A'} · {s.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            disabled={!selectedClassId || !selectedStudentId || assignMutation.isPending}
            onClick={() => assignMutation.mutate()}
          >
            {assignMutation.isPending ? 'Assigning...' : 'Assign Monitor'}
          </Button>
        </CardContent>
      </Card>

      {/* Active Monitors Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Class Monitors</CardTitle>
          <CardDescription>
            Enable temporary or scheduled attendance marking windows when you are unavailable.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {activeMonitors.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No class monitors appointed yet.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class / Subject</TableHead>
                  <TableHead>Monitor Name</TableHead>
                  <TableHead>Roll Number</TableHead>
                  <TableHead>Delegation Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activeMonitors.map((m) => {
                  const now = new Date().toISOString();
                  const currentDel = delegations.find(
                    (d) =>
                      d.class_id === m.class_id &&
                      d.monitor_id === m.student_id &&
                      d.is_active &&
                      now >= d.start_time &&
                      now <= d.end_time
                  );

                  return (
                    <TableRow key={m.id}>
                      <TableCell className="text-xs">
                        <span className="font-medium">{m.classes?.class_code}</span> ·{' '}
                        {m.classes?.subject_name} (Sec {m.classes?.section})
                      </TableCell>
                      <TableCell className="font-medium">{m.profiles?.full_name}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {m.profiles?.roll_number || 'N/A'}
                      </TableCell>
                      <TableCell className="text-xs">
                        {currentDel ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            Active until {formatDateTime(currentDel.end_time)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Inactive</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right space-x-2 whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDelegationMonitor(m)}
                        >
                          <Clock className="h-3.5 w-3.5" />
                          Delegate Attendance
                        </Button>
                        {currentDel && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => deactivateDelegationMutation.mutate(currentDel.id)}
                          >
                            <ShieldOff className="h-3.5 w-3.5" />
                            Disable
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => removeMutation.mutate(m.id)}
                        >
                          Remove
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Delegation History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Delegation Authorization Log</CardTitle>
          <CardDescription>
            Scheduled and temporary attendance permissions expire automatically after the configured end time.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {delegations.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No delegations configured yet.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead>Monitor</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Start Time</TableHead>
                  <TableHead>End Time</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {delegations.map((d) => {
                  const now = new Date().toISOString();
                  const expired = now > d.end_time;
                  const activeNow = d.is_active && now >= d.start_time && !expired;

                  return (
                    <TableRow key={d.id}>
                      <TableCell className="text-xs">
                        {d.classes?.class_code} · {d.classes?.subject_name}
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        {d.profiles?.full_name} ({d.profiles?.roll_number})
                      </TableCell>
                      <TableCell className="text-xs capitalize">
                        {d.delegation_type.replace('_', ' ')}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {formatDateTime(d.start_time)}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {formatDateTime(d.end_time)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {activeNow ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            Active
                          </span>
                        ) : !d.is_active ? (
                          <span className="text-muted-foreground">Revoked</span>
                        ) : expired ? (
                          <span className="text-amber-600 dark:text-amber-400">Expired</span>
                        ) : (
                          <span className="text-primary">Scheduled</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {d.is_active && !expired && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => deactivateDelegationMutation.mutate(d.id)}
                          >
                            Deactivate
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create Delegation Dialog */}
      <Dialog
        open={Boolean(delegationMonitor)}
        onOpenChange={(open) => !open && setDelegationMonitor(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Authorize Monitor Attendance Marking
            </DialogTitle>
            <DialogDescription>
              Grant temporary permission to {delegationMonitor?.profiles?.full_name} for{' '}
              {delegationMonitor?.classes?.subject_name}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Authorization Mode</Label>
              <Select
                value={delegationType}
                onValueChange={(v) => setDelegationType(v as 'single_session' | 'scheduled')}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="single_session">
                    Temporary (Single Attendance Session)
                  </SelectItem>
                  <SelectItem value="scheduled">Scheduled Date & Time Range</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {delegationType === 'single_session' && (
              <div className="space-y-1.5">
                <Label htmlFor="target-date">Session Date</Label>
                <Input
                  id="target-date"
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="del-start">Start Date & Time</Label>
                <Input
                  id="del-start"
                  type="datetime-local"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="del-end">Expiry Date & Time</Label>
                <Input
                  id="del-end"
                  type="datetime-local"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDelegationMonitor(null)}>
              Cancel
            </Button>
            <Button
              disabled={createDelegationMutation.isPending}
              onClick={() => createDelegationMutation.mutate()}
            >
              {createDelegationMutation.isPending ? 'Activating...' : 'Enable Permissions'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
