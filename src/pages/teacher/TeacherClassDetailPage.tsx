import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarCheck, Trash2, UserPlus } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { AttendanceRegisterMatrix } from '../../components/AttendanceRegisterMatrix';
import { apiFetch } from '../../lib/api';
import { formatDisplayEmail } from '../../lib/utils';
import type { ClassItem, EnrolledStudent, StudentInvitation } from '../../types';

export function TeacherClassDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['class-detail', id],
    queryFn: () =>
      apiFetch<{
        classItem: ClassItem;
        students: EnrolledStudent[];
        invitations: StudentInvitation[];
      }>(`/api/classes/${id}`),
    enabled: Boolean(id),
  });

  const removeEnrollment = useMutation({
    mutationFn: (enrollmentId: string) =>
      apiFetch(`/api/enrollments/${enrollmentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['class-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      toast.success('Student removed from class.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const activatePendingMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ enrolledCount: number }>('/api/students/activate-pending', {
        method: 'POST',
        body: JSON.stringify({ class_id: id }),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['class-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['attendance-matrix'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
      toast.success(`Enrolled ${res.enrolledCount} pending student(s) into this class.`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const cls = data?.classItem;
  if (!cls) {
    return (
      <Card>
        <CardContent className="py-10 text-center space-y-3">
          <p className="font-medium">Class not found</p>
          <Button variant="outline" onClick={() => navigate('/teacher/classes')}>
            Back to My Classes
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <button
            onClick={() => navigate('/teacher/classes')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Classes
          </button>
          <h1 className="text-2xl font-bold tracking-tight">
            {cls.subject_name} ({cls.class_code})
          </h1>
          <p className="text-sm text-muted-foreground">
            {cls.class_name} · Section {cls.section} · {cls.semester} {cls.academic_year} ·
            Threshold {cls.attendance_threshold}%
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(`/teacher/students?classId=${cls.id}`)}
          >
            <UserPlus className="h-4 w-4" />
            Manage Students
          </Button>
          <Button
            size="sm"
            onClick={() => navigate(`/teacher/attendance?classId=${cls.id}`)}
          >
            <CalendarCheck className="h-4 w-4" />
            Mark Attendance
          </Button>
        </div>
      </div>

      <Tabs defaultValue="register" className="space-y-4">
        <TabsList>
          <TabsTrigger value="register">Attendance Sheet</TabsTrigger>
          <TabsTrigger value="roster">
            Roster ({data?.students.length || 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="register">
          <Card>
            <CardContent className="pt-5">
              <AttendanceRegisterMatrix classId={cls.id} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="roster" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Enrolled Students ({data?.students.length || 0})
              </CardTitle>
              <CardDescription>
                Attendance percentage calculated as (Present + Late) / (Total - Excused) × 100
              </CardDescription>
            </CardHeader>
            <CardContent>
          {(data?.students || []).length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground space-y-3">
              <p>No students enrolled in this class yet.</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/teacher/students?classId=${cls.id}`)}
              >
                Add or Import Students
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Roll Number</TableHead>
                  <TableHead>Student Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead className="text-right">Present</TableHead>
                  <TableHead className="text-right">Late</TableHead>
                  <TableHead className="text-right">Absent</TableHead>
                  <TableHead className="text-right">Excused</TableHead>
                  <TableHead className="text-right">Attendance %</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data!.students.map((stu) => {
                  const pct = stu.stats?.percentage ?? 0;
                  const below = (stu.stats?.total ?? 0) > 0 && pct < Number(cls.attendance_threshold);
                  return (
                    <TableRow key={stu.id}>
                      <TableCell className="font-mono text-xs">
                        {stu.roll_number || 'N/A'}
                      </TableCell>
                      <TableCell className="font-medium">{stu.full_name}</TableCell>
                      <TableCell className="text-muted-foreground text-xs">
                        {formatDisplayEmail(stu.email)}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {stu.stats?.present ?? 0}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {stu.stats?.late ?? 0}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {stu.stats?.absent ?? 0}
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {stu.stats?.excused ?? 0}
                      </TableCell>
                      <TableCell
                        className={`text-right font-mono font-semibold tabular-nums ${
                          below ? 'text-destructive' : ''
                        }`}
                      >
                        {pct.toFixed(2)}%
                        {below && <span className="ml-1.5 text-xs font-normal">(Low)</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {stu.enrollment_id && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => removeEnrollment.mutate(stu.enrollment_id!)}
                            aria-label="Remove student"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

      {(data?.invitations || []).length > 0 && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                Pending Account Claims ({data!.invitations.length})
              </CardTitle>
              <CardDescription>
                Click &ldquo;Enroll All Now&rdquo; to activate these students onto your class roster and attendance sheet immediately.
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => activatePendingMutation.mutate()}
              disabled={activatePendingMutation.isPending}
            >
              {activatePendingMutation.isPending
                ? 'Enrolling...'
                : `Enroll All Now (${data!.invitations.length})`}
            </Button>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Roll Number</TableHead>
                  <TableHead>Student Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data!.invitations.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs">{inv.roll_number}</TableCell>
                    <TableCell className="font-medium">{inv.full_name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{inv.email || '—'}</TableCell>
                    <TableCell className="text-xs text-amber-600 dark:text-amber-400">
                      Pending Student Signup
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
