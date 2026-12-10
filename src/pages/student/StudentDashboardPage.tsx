import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  CalendarCheck,
  Clock,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { useAuth } from '../../hooks/useAuth';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatDisplayDate } from '../../lib/utils';

interface StudentDashboardResponse {
  summary: {
    totalEnrolledClasses: number;
    overallPercentage: number;
    totalSessions: number;
    presentCount: number;
    lateCount: number;
    absentCount: number;
    excusedCount: number;
  };
  subjectBreakdown: Array<{
    classId: string;
    className: string;
    subjectName: string;
    classCode: string;
    section: string;
    teacherName: string;
    threshold: number;
    totalSessions: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    percentage: number;
    belowThreshold: boolean;
  }>;
  recentActivity: Array<{
    id: string;
    class_id: string;
    status: string;
    attendance_sessions: {
      attendance_date: string;
      marked_by_role: string;
      status: string;
    };
  }>;
}

export function StudentDashboardPage() {
  const { profile, monitorAssignments, isMonitor } = useAuth();
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', 'student', profile?.id],
    queryFn: () => apiFetch<StudentDashboardResponse>('/api/reports/dashboard'),
    enabled: Boolean(profile),
  });

  const summary = data?.summary;
  const subjects = data?.subjectBreakdown || [];
  const lowSubjects = subjects.filter((s) => s.belowThreshold);

  const nowIso = new Date().toISOString();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{profile?.full_name}</h1>
          <p className="text-sm text-muted-foreground">
            Roll Number: <span className="font-mono text-foreground">{profile?.roll_number || 'Not Set'}</span>
            {profile?.registration_number ? ` · Reg: ${profile.registration_number}` : ''}
            {profile?.department ? ` · ${profile.department}` : ''}
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={() => navigate('/student/attendance')}>
          View My Attendance
        </Button>
      </div>

      {/* Low Attendance Threshold Warning */}
      {lowSubjects.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25">
          <CardContent className="py-4 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Attendance Below Threshold</p>
              <p className="text-xs mt-0.5">
                {lowSubjects
                  .map(
                    (s) =>
                      `${s.subjectName} (${s.percentage.toFixed(2)}% vs ${s.threshold}% required)`
                  )
                  .join(' · ')}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Enrolled Classes</span>
              <BookOpen className="h-4 w-4 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums">
              {isLoading ? <Skeleton className="h-8 w-14" /> : summary?.totalEnrolledClasses ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Active course enrollments</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Overall Attendance</span>
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
            </CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums">
              {isLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : (
                `${(summary?.overallPercentage ?? 0).toFixed(2)}%`
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              {summary?.totalSessions ?? 0} total sessions recorded
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Present / Late</CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {isLoading ? (
                <Skeleton className="h-8 w-16" />
              ) : (
                (summary?.presentCount ?? 0) + (summary?.lateCount ?? 0)
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground tabular-nums">
              {summary?.presentCount ?? 0} present · {summary?.lateCount ?? 0} late
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Absent / Excused</CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums text-destructive">
              {isLoading ? <Skeleton className="h-8 w-16" /> : summary?.absentCount ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground tabular-nums">
              {summary?.excusedCount ?? 0} excused sessions excluded
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Conditional Class Monitor Responsibilities Section */}
      {isMonitor && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              My Monitor Responsibilities
            </CardTitle>
            <CardDescription>
              Assigned Class Monitor (CR) delegation details and authorization window.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {monitorAssignments.map((assign) => {
              const del = assign.activeDelegation;
              const isAuthorized =
                Boolean(del?.is_active) &&
                Boolean(del && nowIso >= del.start_time && nowIso <= del.end_time);

              return (
                <div
                  key={assign.id}
                  className="rounded-md border border-border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                      {assign.classes.class_name} · {assign.classes.subject_name} (
                      {assign.classes.class_code})
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Instructor: {assign.classes.profiles?.full_name || 'Teacher'} · Monitor Status: Active
                    </p>
                    {isAuthorized && del ? (
                      <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" />
                        Authorization Active · Expires {formatDateTime(del.end_time)}
                      </p>
                    ) : (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        Your attendance marking permissions are currently inactive. Please contact your teacher.
                      </p>
                    )}
                  </div>

                  {isAuthorized && (
                    <Button
                      size="sm"
                      onClick={() =>
                        navigate(`/student/monitor/mark?classId=${assign.class_id}`)
                      }
                    >
                      <CalendarCheck className="h-4 w-4" />
                      Mark Attendance
                    </Button>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Subject-wise Chart & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Subject-wise Attendance Progress</CardTitle>
            <CardDescription>Percentage across each enrolled course</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : subjects.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                You are not enrolled in any classes yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjects}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="classCode" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar
                    dataKey="percentage"
                    name="Attendance %"
                    fill="#4f46e5"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">Recent Attendance Activity</CardTitle>
              <CardDescription>Your latest recorded class sessions</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/student/history')}>
              View History
            </Button>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : (data?.recentActivity || []).length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                No attendance records yet.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {(data?.recentActivity || []).map((rec) => {
                  const sub = subjects.find((s) => s.classId === rec.class_id);
                  return (
                    <div
                      key={rec.id}
                      className="py-2.5 flex items-center justify-between text-xs gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">
                          {sub ? `${sub.classCode} · ${sub.subjectName}` : 'Course Session'}
                        </p>
                        <p className="text-muted-foreground font-mono">
                          {formatDisplayDate(rec.attendance_sessions.attendance_date)}
                        </p>
                      </div>
                      <span
                        className={`font-semibold capitalize shrink-0 ${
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
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
