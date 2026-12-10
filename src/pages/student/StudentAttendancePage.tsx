import { useQuery } from '@tanstack/react-query';
import {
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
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

interface StudentDashboardResponse {
  summary: {
    overallPercentage: number;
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
}

export function StudentAttendancePage() {
  const { profile } = useAuth();

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', 'student', profile?.id],
    queryFn: () => apiFetch<StudentDashboardResponse>('/api/reports/dashboard'),
    enabled: Boolean(profile),
  });

  const subjects = data?.subjectBreakdown || [];
  const summary = data?.summary;

  const pieData = summary
    ? [
        { name: 'Present', value: summary.presentCount, color: '#16a34a' },
        { name: 'Late', value: summary.lateCount, color: '#d97706' },
        { name: 'Absent', value: summary.absentCount, color: '#dc2626' },
        { name: 'Excused', value: summary.excusedCount, color: '#64748b' },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Attendance Analytics</h1>
        <p className="text-sm text-muted-foreground">
          Subject-wise breakdown calculated using (Present + Late) / (Total - Excused) × 100.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Subject Attendance Comparison</CardTitle>
            <CardDescription>Eligibility percentage across enrolled courses</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : subjects.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No enrolled subjects to display.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={subjects}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="classCode" tick={{ fontSize: 11 }} />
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
            <CardTitle className="text-base">Overall Status Distribution</CardTitle>
            <CardDescription>
              Cumulative rate:{' '}
              <span className="font-mono font-semibold text-foreground">
                {(summary?.overallPercentage ?? 0).toFixed(2)}%
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {isLoading ? (
              <Skeleton className="h-full w-full" />
            ) : pieData.every((d) => d.value === 0) ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                No attendance records yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={55}
                    outerRadius={88}
                    paddingAngle={2}
                  >
                    {pieData.map((entry) => (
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
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Subject-wise Attendance Summary</CardTitle>
        </CardHeader>
        <CardContent>
          {subjects.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No subjects found.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Teacher</TableHead>
                  <TableHead className="text-right">Present</TableHead>
                  <TableHead className="text-right">Late</TableHead>
                  <TableHead className="text-right">Absent</TableHead>
                  <TableHead className="text-right">Excused</TableHead>
                  <TableHead className="text-right">Percentage</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {subjects.map((sub) => (
                  <TableRow key={sub.classId}>
                    <TableCell className="font-mono text-xs">{sub.classCode}</TableCell>
                    <TableCell className="font-medium">{sub.subjectName}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{sub.teacherName}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{sub.present}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{sub.late}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{sub.absent}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{sub.excused}</TableCell>
                    <TableCell className="text-right font-mono font-semibold tabular-nums">
                      {sub.percentage.toFixed(2)}%
                    </TableCell>
                    <TableCell className="text-right text-xs">
                      {sub.totalSessions === 0 ? (
                        <span className="text-muted-foreground">No Data</span>
                      ) : sub.belowThreshold ? (
                        <span className="text-destructive font-medium">
                          Below {sub.threshold}%
                        </span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          Eligible
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
