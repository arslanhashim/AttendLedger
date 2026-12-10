import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, Clock, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { useAuth } from '../../hooks/useAuth';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatDisplayDate } from '../../lib/utils';
import type { AttendanceDelegation, AttendanceSession } from '../../types';

export function StudentMonitorPage({ tab = 'overview' }: { tab?: 'overview' | 'delegations' }) {
  const { monitorAssignments, isMonitor } = useAuth();
  const navigate = useNavigate();

  const { data: delData } = useQuery({
    queryKey: ['delegations', 'monitor'],
    queryFn: () => apiFetch<{ delegations: AttendanceDelegation[] }>('/api/delegations'),
    enabled: isMonitor,
  });

  const { data: sessData } = useQuery({
    queryKey: ['sessions', 'monitor'],
    queryFn: () => apiFetch<{ sessions: AttendanceSession[] }>('/api/attendance/sessions?markedByRole=monitor'),
    enabled: isMonitor,
  });

  if (!isMonitor) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-2">
          <ShieldCheck className="h-8 w-8 mx-auto text-muted-foreground" />
          <p className="font-medium">No Active Monitor Assignments</p>
          <p className="text-sm text-muted-foreground">
            Only students appointed as a Class Monitor (CR) by a teacher have access to this section.
          </p>
        </CardContent>
      </Card>
    );
  }

  const nowIso = new Date().toISOString();
  const delegations = delData?.delegations || [];
  const monitorSessions = sessData?.sessions || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">
          {tab === 'delegations' ? 'Delegation Status' : 'My Monitor Responsibilities'}
        </h1>
        <p className="text-sm text-muted-foreground">
          Monitor authorization periods are controlled strictly by your course instructor.
        </p>
      </div>

      {/* Assigned Classes & Live Delegation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {monitorAssignments.map((assign) => {
          const del = assign.activeDelegation;
          const activeNow =
            Boolean(del?.is_active) &&
            Boolean(del && nowIso >= del.start_time && nowIso <= del.end_time);

          return (
            <Card key={assign.id}>
              <CardHeader>
                <CardTitle className="text-base">
                  {assign.classes.class_name} · {assign.classes.subject_name}
                </CardTitle>
                <CardDescription>
                  {assign.classes.class_code} · Sec {assign.classes.section} · Teacher:{' '}
                  {assign.classes.profiles?.full_name || 'Instructor'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">Monitor Status</p>
                    <p className="font-medium text-emerald-600 dark:text-emerald-400 mt-0.5">
                      Active Monitor
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Authorization Status</p>
                    <p
                      className={`font-medium mt-0.5 ${
                        activeNow
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {activeNow ? 'Authorized' : 'Inactive'}
                    </p>
                  </div>
                </div>

                {activeNow && del ? (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />
                      Delegation expires: <span className="font-mono text-foreground">{formatDateTime(del.end_time)}</span>
                    </p>
                    <Button
                      className="w-full"
                      onClick={() => navigate(`/student/monitor/mark?classId=${assign.class_id}`)}
                    >
                      <CalendarCheck className="h-4 w-4" />
                      Mark Attendance
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-amber-700 dark:text-amber-400 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-3">
                    Your attendance marking permissions are currently inactive. Please contact your teacher.
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Delegation Schedule Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Delegation History & Windows</CardTitle>
        </CardHeader>
        <CardContent>
          {delegations.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No delegation windows have been granted yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Start Time</TableHead>
                  <TableHead>Expiry Time</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {delegations.map((d) => {
                  const expired = nowIso > d.end_time;
                  const active = d.is_active && nowIso >= d.start_time && !expired;
                  return (
                    <TableRow key={d.id}>
                      <TableCell className="text-xs font-medium">
                        {d.classes?.class_code} · {d.classes?.subject_name}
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
                        {active ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            Active
                          </span>
                        ) : !d.is_active ? (
                          <span className="text-muted-foreground">Deactivated</span>
                        ) : expired ? (
                          <span className="text-amber-600 dark:text-amber-400">Expired</span>
                        ) : (
                          <span className="text-primary">Scheduled</span>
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

      {/* Monitor-marked Sessions */}
      {tab === 'overview' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sessions Marked as Monitor</CardTitle>
            <CardDescription>Review status from your course instructor</CardDescription>
          </CardHeader>
          <CardContent>
            {monitorSessions.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center">
                You have not submitted any monitor attendance sessions yet.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Review Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {monitorSessions.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-xs">
                        {formatDisplayDate(s.attendance_date)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {s.classes?.class_code} · {s.classes?.subject_name}
                      </TableCell>
                      <TableCell className="text-xs capitalize font-medium">
                        {s.status.replace('_', ' ')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
