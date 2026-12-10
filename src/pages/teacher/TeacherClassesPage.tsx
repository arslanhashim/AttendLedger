import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Edit2, Plus, Search, Trash2, Users } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog';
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
import { Skeleton } from '../../components/ui/skeleton';
import { apiFetch } from '../../lib/api';
import { formatDisplayDate } from '../../lib/utils';
import type { ClassItem } from '../../types';

const classFormSchema = z.object({
  class_name: z.string().trim().min(2, 'Class name is required'),
  subject_name: z.string().trim().min(2, 'Subject name is required'),
  class_code: z.string().trim().min(2, 'Class code is required'),
  semester: z.string().trim().min(1, 'Semester is required'),
  academic_year: z.string().trim().min(4, 'Academic year is required'),
  section: z.string().trim().min(1, 'Section is required'),
  description: z.string().trim().max(500).optional(),
  attendance_threshold: z.coerce.number().min(0).max(100),
});

type ClassFormValues = z.infer<typeof classFormSchema>;

export function TeacherClassesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [deletingClass, setDeletingClass] = useState<ClassItem | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['classes'],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ClassFormValues>({
    resolver: zodResolver(classFormSchema) as never,
    defaultValues: {
      attendance_threshold: 75,
      academic_year: '2025-2026',
      semester: 'Spring',
      section: 'A',
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (values: ClassFormValues) => {
      if (editingClass) {
        return apiFetch(`/api/classes/${editingClass.id}`, {
          method: 'PATCH',
          body: JSON.stringify(values),
        });
      }
      return apiFetch('/api/classes', {
        method: 'POST',
        body: JSON.stringify(values),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success(editingClass ? 'Class updated.' : 'Class created.');
      setDialogOpen(false);
      setEditingClass(null);
      reset();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/classes/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      toast.success('Class deleted.');
      setDeletingClass(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const classes = data?.classes || [];
  const semesters = Array.from(new Set(classes.map((c) => c.semester)));

  const filtered = classes.filter((c) => {
    const matchesSemester = semesterFilter === 'all' || c.semester === semesterFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      c.class_name.toLowerCase().includes(q) ||
      c.subject_name.toLowerCase().includes(q) ||
      c.class_code.toLowerCase().includes(q);
    return matchesSemester && matchesSearch;
  });

  const openCreate = () => {
    setEditingClass(null);
    reset({
      class_name: '',
      subject_name: '',
      class_code: '',
      semester: 'Spring',
      academic_year: '2025-2026',
      section: 'A',
      description: '',
      attendance_threshold: 75,
    });
    setDialogOpen(true);
  };

  const openEdit = (cls: ClassItem) => {
    setEditingClass(cls);
    reset({
      class_name: cls.class_name,
      subject_name: cls.subject_name,
      class_code: cls.class_code,
      semester: cls.semester,
      academic_year: cls.academic_year,
      section: cls.section,
      description: cls.description || '',
      attendance_threshold: Number(cls.attendance_threshold ?? 75),
    });
    setDialogOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Classes</h1>
          <p className="text-sm text-muted-foreground">
            Create and manage your courses, subjects, thresholds, and enrolled cohorts.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Create Class
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
          <Input
            placeholder="Search by class name, subject, or code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-secondary rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setSemesterFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              semesterFilter === 'all'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            All Semesters
          </button>
          {semesters.map((sem) => (
            <button
              key={sem}
              type="button"
              onClick={() => setSemesterFilter(sem)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                semesterFilter === sem
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {sem}
            </button>
          ))}
        </div>
      </div>

      {/* Class Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Skeleton className="h-52 w-full" />
          <Skeleton className="h-52 w-full" />
          <Skeleton className="h-52 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <BookOpen className="h-8 w-8 mx-auto text-muted-foreground" />
            <div className="space-y-1">
              <p className="font-medium">No classes found</p>
              <p className="text-sm text-muted-foreground">
                Create your first class to enroll students and mark attendance.
              </p>
            </div>
            <Button onClick={openCreate}>Create Class</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((cls) => (
            <Card key={cls.id} className="flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-mono text-muted-foreground">
                      {cls.class_code} · Sec {cls.section} · {cls.semester} {cls.academic_year}
                    </p>
                    <CardTitle className="text-base truncate">{cls.subject_name}</CardTitle>
                    <CardDescription className="truncate">{cls.class_name}</CardDescription>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => openEdit(cls)}
                      aria-label="Edit class"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      onClick={() => setDeletingClass(cls)}
                      aria-label="Delete class"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {cls.description && (
                  <p className="text-xs text-muted-foreground line-clamp-2">{cls.description}</p>
                )}

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border text-xs">
                  <div>
                    <p className="text-muted-foreground">Students</p>
                    <p className="font-mono font-semibold tabular-nums mt-0.5">
                      {cls.studentCount ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Sessions</p>
                    <p className="font-mono font-semibold tabular-nums mt-0.5">
                      {cls.sessionCount ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Avg. Rate</p>
                    <p className="font-mono font-semibold tabular-nums mt-0.5">
                      {(cls.avgAttendance ?? 0).toFixed(2)}%
                    </p>
                  </div>
                </div>

                <div className="text-xs text-muted-foreground flex items-center justify-between">
                  <span>Threshold: {cls.attendance_threshold}%</span>
                  <span>Created {formatDisplayDate(cls.created_at)}</span>
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => navigate(`/teacher/classes/${cls.id}`)}
                  >
                    <Users className="h-3.5 w-3.5" />
                    Roster & Details
                  </Button>
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => navigate(`/teacher/attendance?classId=${cls.id}`)}
                  >
                    Mark
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingClass ? 'Edit Class' : 'Create New Class'}</DialogTitle>
            <DialogDescription>
              Configure course metadata and minimum attendance eligibility threshold.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="class_name">Class / Cohort Name</Label>
                <Input
                  id="class_name"
                  placeholder="BS Computer Science - 6th"
                  {...register('class_name')}
                />
                {errors.class_name && (
                  <p className="text-xs text-destructive">{errors.class_name.message}</p>
                )}
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="subject_name">Subject Name</Label>
                <Input
                  id="subject_name"
                  placeholder="Software Engineering"
                  {...register('subject_name')}
                />
                {errors.subject_name && (
                  <p className="text-xs text-destructive">{errors.subject_name.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="class_code">Class Code</Label>
                <Input id="class_code" placeholder="CS-301" {...register('class_code')} />
                {errors.class_code && (
                  <p className="text-xs text-destructive">{errors.class_code.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="section">Section</Label>
                <Input id="section" placeholder="A" {...register('section')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="semester">Semester</Label>
                <Input id="semester" placeholder="Spring" {...register('semester')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="academic_year">Academic Year</Label>
                <Input id="academic_year" placeholder="2025-2026" {...register('academic_year')} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="attendance_threshold">Attendance Threshold (%)</Label>
                <Input
                  id="attendance_threshold"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  {...register('attendance_threshold')}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="description">Description (Optional)</Label>
                <Input
                  id="description"
                  placeholder="Core lecture and lab schedule..."
                  {...register('description')}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending
                  ? 'Saving...'
                  : editingClass
                  ? 'Save Changes'
                  : 'Create Class'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(deletingClass)}
        onOpenChange={(open) => !open && setDeletingClass(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deletingClass?.subject_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the class, enrollments, monitor assignments, and all associated attendance history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingClass && deleteMutation.mutate(deletingClass.id)}
            >
              Delete Class
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
