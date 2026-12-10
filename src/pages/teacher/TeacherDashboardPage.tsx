import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { useAuth } from '../../hooks/useAuth';
import { useOfflineSync } from '../../hooks/useOfflineSync';
import { apiFetch } from '../../lib/api';
import { formatDisplayDate } from '../../lib/utils';

interface TeacherDashboardResponse {
  summary: {
    totalClasses: number;
    totalStudents: number;
    totalSessions: number;
    averageAttendance: number;
    pendingReviewSessions: number;
  };
  trends: Array<{ date: string; percentage: number; present: number; absent: number }>;
  presentVsAbsent: Array<{ name: string; value: number; color: string }>;
  classComparison: Array<{ classCode: string; className: string; percentage: number; sessions: number }>;
  monthlyOverview: Array<{ month: string; present: number; absent: number; excused: number; percentage: number }>;
  recentActivity: Array<{
    id: string;
    attendance_date: string;
    marked_by_role: 'teacher' | 'monitor';
    status: string;
    profiles?: { full_name: string };
    classes?: { class_name: string; subject_name: string; class_code: string };
  }>;
}

export function TeacherDashboardPage() {
  const { profile } = useAuth();
  const { pendingCount, syncAllPending, isOnline, isSyncing } = useOfflineSync();
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', 'teacher', profile?.id],
    queryFn: () => apiFetch<TeacherDashboardResponse>('/api/reports/dashboard'),
    enabled: Boolean(profile),
  });

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Welcome back, {profile?.full_name}
          </h1>
          <p className="text-sm text-muted-foreground">
            Overview of your courses, attendance sessions, monitor reviews, and offline queue.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate('/teacher/classes')}>
            <Plus className="h-4 w-4" />
            Create Class
          </Button>
          <Button size="sm" onClick={() => navigate('/teacher/attendance')}>
            <CalendarCheck className="h-4 w-4" />
            Mark Attendance
          </Button>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Classes</CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums">
              {isLoading ? <Skeleton className="h-8 w-16" /> : summary?.totalClasses ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Active subject offerings</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Students</CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums">
              {isLoading ? <Skeleton className="h-8 w-16" /> : summary?.totalStudents ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Unique enrolled learners</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Sessions</CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums">
              {isLoading ? <Skeleton className="h-8 w-16" /> : summary?.totalSessions ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Recorded class meetings</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Average Attendance</CardDescription>
            <CardTitle className="text-2xl font-mono tabular-nums">
              {isLoading ? (
                <Skeleton className="h-8 w-20" />
              ) : (
                `${(summary?.averageAttendance ?? 0).toFixed(2)}%`
              )}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">Across all eligible sessions</p>
          </CardContent>
        </Card>
      </div>

      {/* Conditional Action Notice (only rendered when items need attention) */}
      {(pendingCount > 0 || (summary?.pendingReviewSessions ?? 0) > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300/70 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-xs">
          <div className="text-amber-900 dark:text-amber-200 font-medium space-x-3">
            {pendingCount > 0 && (
              <span className="tabular-nums">{pendingCount} offline session(s) queued for sync</span>
            )}
            {(summary?.pendingReviewSessions ?? 0) > 0 && (
              <span className="tabular-nums">
                {summary?.pendingReviewSessions} monitor-marked session(s) awaiting review
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {pendingCount > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={!isOnline || isSyncing}
                onClick={() => syncAllPending(false)}
              >
                {isSyncing ? 'Syncing...' : 'Sync Queue'}
              </Button>
            )}
            {(summary?.pendingReviewSessions ?? 0) > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => navigate('/teacher/history')}
              >
                Review Sessions
              </Button>
            )}
          </div>
        </div>
      )}

      {/* 4 Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Attendance Trends</CardTitle>
            <CardDescription>Session-by-session attendance percentage</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : (data?.trends || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Mark your first attendance session to view trends.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data?.trends || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="percentage"
                    name="Attendance %"
                    stroke="#4f46e5"
                    fill="#4f46e5"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Present vs Absent Statistics</CardTitle>
            <CardDescription>Distribution across all recorded statuses</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : (data?.presentVsAbsent || []).every((d) => d.value === 0) ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No attendance records recorded yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data?.presentVsAbsent || []}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={55}
                    outerRadius={88}
                    paddingAngle={2}
                  >
                    {(data?.presentVsAbsent || []).map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Class-wise Attendance Comparison</CardTitle>
            <CardDescription>Average attendance percentage per class offering</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : (data?.classComparison || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Create classes and record sessions to compare performance.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.classComparison || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="className" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="percentage" name="Attendance %" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Monthly Attendance Overview</CardTitle>
            <CardDescription>Present vs absent headcounts grouped by month</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : (data?.monthlyOverview || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                Monthly statistics will populate as sessions are saved.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.monthlyOverview || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="present" name="Attended (Present + Late)" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="absent" name="Absent" fill="#dc2626" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Activity */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Recent Activity</CardTitle>
            <CardDescription>Latest attendance sessions marked by you or class monitors</CardDescription>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/teacher/history')}>
            View All
          </Button>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : (data?.recentActivity || []).length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No recent attendance sessions yet.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {(data?.recentActivity || []).map((act) => (
                <div
                  key={act.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">
                      {act.classes?.class_name} · {act.classes?.subject_name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {act.classes?.class_code} · Marked by {act.profiles?.full_name || 'User'} (
                      {act.marked_by_role === 'monitor' ? 'Class Monitor' : 'Teacher'})
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs tabular-nums">
                    <span className="font-mono text-muted-foreground">
                      {formatDisplayDate(act.attendance_date)}
                    </span>
                    <span
                      className={
                        act.status === 'pending_review'
                          ? 'text-amber-600 dark:text-amber-400 font-medium'
                          : act.status === 'flagged'
                          ? 'text-destructive font-medium'
                          : 'text-emerald-600 dark:text-emerald-400 font-medium'
                      }
                    >
                      {act.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
