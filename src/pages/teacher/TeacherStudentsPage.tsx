import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { BulkImportDialog } from '../../components/BulkImportDialog';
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
import { Switch } from '../../components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { apiFetch } from '../../lib/api';
import type { ClassItem, StudentInvitation } from '../../types';

const addStudentSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required'),
  email: z.string().trim().email('Valid email is required'),
  roll_number: z.string().trim().min(1, 'Roll number is required'),
  registration_number: z.string().trim().optional(),
  class_id: z.string().uuid('Select a class'),
  send_invite: z.boolean().default(false),
});

type AddStudentForm = z.infer<typeof addStudentSchema>;

interface EnrollmentRow {
  id: string;
  class_id: string;
  enrollment_date: string;
  profiles: {
    id: string;
    full_name: string;
    email: string;
    roll_number: string | null;
    registration_number: string | null;
  };
  classes: {
    id: string;
    class_name: string;
    subject_name: string;
    class_code: string;
    section: string;
  };
}

export function TeacherStudentsPage() {
  const [searchParams] = useSearchParams();
  const initialClass = searchParams.get('classId') || 'all';
  const openImportParam = searchParams.get('import') === 'true';

  const queryClient = useQueryClient();
  const [classFilter, setClassFilter] = useState<string>(initialClass);
  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(openImportParam);

  useEffect(() => {
    if (openImportParam) setImportOpen(true);
  }, [openImportParam]);

  const { data: classesData } = useQuery({
    queryKey: ['classes'],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
  });

  const classes = classesData?.classes || [];

  const { data: studentsData, isLoading } = useQuery({
    queryKey: ['students', classFilter, search],
    queryFn: () => {
      const params = new URLSearchParams();
      if (classFilter !== 'all') params.set('classId', classFilter);
      if (search.trim()) params.set('search', search.trim());
      return apiFetch<{ students: EnrollmentRow[]; invitations: StudentInvitation[] }>(
        `/api/students?${params.toString()}`
      );
    },
  });

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<AddStudentForm>({
    resolver: zodResolver(addStudentSchema) as never,
    defaultValues: {
      class_id: initialClass !== 'all' ? initialClass : '',
      send_invite: false,
    },
  });

  const addMutation = useMutation({
    mutationFn: (values: AddStudentForm) =>
      apiFetch<{ outcome: string; reason?: string }>('/api/students', {
        method: 'POST',
        body: JSON.stringify(values),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      if (res.outcome === 'enrolled') {
        toast.success('Existing student account enrolled in class.');
      } else if (res.outcome === 'invited') {
        toast.success('Student invitation created. They will be auto-enrolled upon registration.');
      } else {
        toast.info(res.reason || 'Student already enrolled or invited.');
      }
      setAddOpen(false);
      reset();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const removeEnrollment = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/enrollments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['classes'] });
      toast.success('Enrollment removed.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revokeInvitation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/students/invitations/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      toast.success('Pending invitation revoked.');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const enrolledList = studentsData?.students || [];
  const invitationList = studentsData?.invitations || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Student Management</h1>
          <p className="text-sm text-muted-foreground">
            Enroll students individually or in bulk from Excel/CSV without duplicating student accounts.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={classes.length === 0}
            onClick={() => setImportOpen(true)}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Bulk Import (Excel/CSV)
          </Button>
          <Button
            disabled={classes.length === 0}
            onClick={() => {
              if (classes[0] && !watch('class_id')) setValue('class_id', classes[0].id);
              setAddOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" />
            Add Student
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 absolute left-3 top-3 text-muted-foreground" />
          <Input
            placeholder="Search by student name, roll number, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="w-full sm:w-64">
          <Select value={classFilter} onValueChange={setClassFilter}>
            <SelectTrigger>
              <SelectValue placeholder="Filter by class" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {classes.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.class_code} · {c.subject_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Tabs defaultValue="enrolled">
        <TabsList>
          <TabsTrigger value="enrolled">
            Enrolled Students ({enrolledList.length})
          </TabsTrigger>
          <TabsTrigger value="invitations">
            Pending Invitations ({invitationList.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="enrolled">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Active Class Enrollments</CardTitle>
              <CardDescription>
                One student account can be enrolled across multiple subjects.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : enrolledList.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground space-y-2">
                  <Users className="h-8 w-8 mx-auto text-muted-foreground" />
                  <p>No enrolled students match the current filter.</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Roll Number</TableHead>
                      <TableHead>Full Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Reg. Number</TableHead>
                      <TableHead>Class / Subject</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {enrolledList.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="font-mono text-xs">
                          {row.profiles?.roll_number || 'N/A'}
                        </TableCell>
                        <TableCell className="font-medium">{row.profiles?.full_name}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.profiles?.email}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {row.profiles?.registration_number || '-'}
                        </TableCell>
                        <TableCell className="text-xs">
                          {row.classes?.class_code} · {row.classes?.subject_name} (Sec{' '}
                          {row.classes?.section})
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => removeEnrollment.mutate(row.id)}
                            aria-label="Remove enrollment"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

        <TabsContent value="invitations">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pending Student Account Claims</CardTitle>
              <CardDescription>
                Students without an existing account are queued here securely and enrolled automatically when they register with their matching email.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {invitationList.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  No pending invitations.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Roll Number</TableHead>
                      <TableHead>Student Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invitationList.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell className="font-mono text-xs">{inv.roll_number}</TableCell>
                        <TableCell className="font-medium">{inv.full_name}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{inv.email}</TableCell>
                        <TableCell className="text-xs">
                          {inv.classes?.class_code} · {inv.classes?.subject_name}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            onClick={() => revokeInvitation.mutate(inv.id)}
                            aria-label="Revoke invitation"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
      </Tabs>

      {/* Individual Add Student Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Student to Class</DialogTitle>
            <DialogDescription>
              If the student already has an account, they are enrolled immediately. Otherwise, a secure claim invitation is created.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit((v) => addMutation.mutate(v))} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Class Enrollment</Label>
              <Select
                value={watch('class_id')}
                onValueChange={(val) => setValue('class_id', val)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a class" />
                </SelectTrigger>
                <SelectContent>
                  {classes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.class_code} · {c.subject_name} (Sec {c.section})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.class_id && (
                <p className="text-xs text-destructive">{errors.class_id.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stu_full_name">Full Name</Label>
              <Input id="stu_full_name" placeholder="Zainab Ali" {...register('full_name')} />
              {errors.full_name && (
                <p className="text-xs text-destructive">{errors.full_name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stu_email">Email</Label>
              <Input
                id="stu_email"
                type="email"
                placeholder="zainab.ali@university.edu"
                {...register('email')}
              />
              {errors.email && (
                <p className="text-xs text-destructive">{errors.email.message}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="stu_roll">University Roll Number</Label>
                <Input id="stu_roll" placeholder="CS-2024-022" {...register('roll_number')} />
                {errors.roll_number && (
                  <p className="text-xs text-destructive">{errors.roll_number.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="stu_reg">Registration No.</Label>
                <Input
                  id="stu_reg"
                  placeholder="REG-2024-904"
                  {...register('registration_number')}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Switch
                id="single_invite"
                checked={watch('send_invite')}
                onCheckedChange={(val) => setValue('send_invite', val)}
              />
              <Label htmlFor="single_invite" className="text-xs cursor-pointer">
                Send Supabase email invitation if student has not registered
              </Label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={addMutation.isPending}>
                {addMutation.isPending ? 'Adding...' : 'Add Student'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {classes.length > 0 && (
        <BulkImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          classes={classes}
          defaultClassId={classFilter !== 'all' ? classFilter : classes[0]?.id}
        />
      )}
    </div>
  );
}
