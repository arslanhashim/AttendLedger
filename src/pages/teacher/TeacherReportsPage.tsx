import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { AttendanceRegisterMatrix } from '../../components/AttendanceRegisterMatrix';
import { apiDownloadBlob, apiFetch } from '../../lib/api';
import { todayIsoDate } from '../../lib/utils';
import type { ClassItem, EnrolledStudent } from '../../types';

type ReportType = 'daily' | 'monthly' | 'student' | 'complete' | 'custom' | 'semester';

export function TeacherReportsPage() {
  const [reportType, setReportType] = useState<ReportType>('complete');
  const [classId, setClassId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [month, setMonth] = useState(todayIsoDate().slice(0, 7));
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [endDate, setEndDate] = useState(todayIsoDate());
  const [downloading, setDownloading] = useState(false);

  const { data: classesData } = useQuery({
    queryKey: ['classes'],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
  });

  const classes = classesData?.classes || [];

  useEffect(() => {
    if (!classId && classes.length > 0) {
      setClassId(classes[0].id);
    }
  }, [classes, classId]);

  const { data: classDetail } = useQuery({
    queryKey: ['class-detail', classId],
    queryFn: () => apiFetch<{ students: EnrolledStudent[] }>(`/api/classes/${classId}`),
    enabled: Boolean(classId && reportType === 'student'),
  });

  const handleDownload = async () => {
    if (!classId) {
      toast.error('Select a class first.');
      return;
    }
    if (reportType === 'student' && !studentId) {
      toast.error('Select a student for the individual report.');
      return;
    }

    setDownloading(true);
    try {
      const params = new URLSearchParams({
        reportType,
        classId,
      });
      if (reportType === 'student') params.set('studentId', studentId);
      if (reportType === 'daily') params.set('date', date);
      if (reportType === 'monthly') params.set('month', month);
      if (reportType === 'custom') {
        params.set('startDate', startDate);
        params.set('endDate', endDate);
      }

      await apiDownloadBlob(
        `/api/exports/excel?${params.toString()}`,
        `Attendance_${reportType}.xlsx`
      );
      toast.success('Excel report downloaded.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setDownloading(false);
    }
  };

  const reportOptions: Array<{ value: ReportType; label: string }> = [
    { value: 'complete', label: 'Complete Class Report' },
    { value: 'daily', label: 'Daily Attendance Report' },
    { value: 'monthly', label: 'Monthly Attendance Report' },
    { value: 'custom', label: 'Custom Date Range Report' },
    { value: 'student', label: 'Individual Student Report' },
    { value: 'semester', label: 'Semester Attendance Report' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Reports &amp; Excel Exports</h1>
          <p className="text-sm text-muted-foreground">
            Preview your formatted register and download color-coded Excel (.xlsx) workbooks.
          </p>
        </div>
        <Button disabled={!classId || downloading} onClick={handleDownload}>
          <Download className="h-4 w-4" />
          {downloading ? 'Generating Workbook...' : 'Download Excel (.xlsx)'}
        </Button>
      </div>

      <Card>
        <CardContent className="pt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div className="space-y-1.5">
            <Label>Report Type</Label>
            <Select value={reportType} onValueChange={(v) => setReportType(v as ReportType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reportOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Class</Label>
            <Select value={classId} onValueChange={setClassId}>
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
          </div>

          {reportType === 'student' && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Student</Label>
              <Select value={studentId} onValueChange={setStudentId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select student" />
                </SelectTrigger>
                <SelectContent>
                  {(classDetail?.students || []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.roll_number || 'N/A'} · {s.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {reportType === 'daily' && (
            <div className="space-y-1.5">
              <Label htmlFor="exp-date">Date</Label>
              <Input
                id="exp-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          )}

          {reportType === 'monthly' && (
            <div className="space-y-1.5">
              <Label htmlFor="exp-month">Month</Label>
              <Input
                id="exp-month"
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </div>
          )}

          {reportType === 'custom' && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="exp-start">Start Date</Label>
                <Input
                  id="exp-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="exp-end">End Date</Label>
                <Input
                  id="exp-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {classId && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Live Excel Register Preview</CardTitle>
            <CardDescription>
              The downloaded <code className="font-mono text-xs">.xlsx</code> workbook mirrors this register sheet with frozen columns, color-coded marks, and summary sheets.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AttendanceRegisterMatrix
              classId={classId}
              reportType={reportType}
              studentId={studentId || undefined}
              date={date}
              month={month}
              startDate={startDate}
              endDate={endDate}
              showExportButton={false}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
