import { useQuery } from '@tanstack/react-query';
import { BookOpen, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Skeleton } from '../../components/ui/skeleton';
import { apiFetch } from '../../lib/api';
import type { ClassItem } from '../../types';

export function StudentClassesPage() {
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['classes', 'student'],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
  });

  const classes = data?.classes || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My Classes</h1>
        <p className="text-sm text-muted-foreground">
          All courses you are currently enrolled in, with subject attendance rates and instructor info.
        </p>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : classes.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <BookOpen className="h-8 w-8 mx-auto text-muted-foreground" />
            <p className="font-medium">No classes enrolled yet</p>
            <p className="text-sm text-muted-foreground">
              Once your teacher enrolls you in a course, it will appear here automatically.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {classes.map((cls) => {
            const pct = cls.attendancePercentage ?? 0;
            const below =
              (cls.recordedSessions ?? 0) > 0 && pct < Number(cls.attendance_threshold || 75);

            return (
              <Card key={cls.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <p className="text-xs font-mono text-muted-foreground">
                        {cls.class_code} · Sec {cls.section} · {cls.semester} {cls.academic_year}
                      </p>
                      <CardTitle className="text-base truncate">{cls.subject_name}</CardTitle>
                      <CardDescription className="truncate">{cls.class_name}</CardDescription>
                    </div>
                    {cls.isMonitor && (
                      <span
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary shrink-0"
                        title="Class Monitor"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        CR
                      </span>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Instructor: <span className="text-foreground font-medium">{cls.teacherName}</span>
                  </p>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border text-xs">
                    <div>
                      <p className="text-muted-foreground">Sessions</p>
                      <p className="font-mono font-semibold tabular-nums mt-0.5">
                        {cls.totalSessions ?? 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Attended</p>
                      <p className="font-mono font-semibold tabular-nums mt-0.5">
                        {(cls.presentCount ?? 0) + (cls.lateCount ?? 0)}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Attendance</p>
                      <p
                        className={`font-mono font-semibold tabular-nums mt-0.5 ${
                          below ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {pct.toFixed(2)}%
                      </p>
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => navigate(`/student/history?classId=${cls.id}`)}
                  >
                    View Subject History
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
