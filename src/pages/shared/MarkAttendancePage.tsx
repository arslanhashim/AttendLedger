import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Clock,
  CloudOff,
  Download,
  RefreshCw,
  Save,
  Search,
  Trash2,
  UserX,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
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
import { Skeleton } from '../../components/ui/skeleton';
import { useAuth } from '../../hooks/useAuth';
import { useOfflineSync } from '../../hooks/useOfflineSync';
import { apiFetch } from '../../lib/api';
import { offlineDb, type OfflineAttendanceRecord } from '../../lib/db';
import { formatDateTime, todayIsoDate } from '../../lib/utils';
import type { AttendanceSession, AttendanceStatus, ClassItem } from '../../types';

interface SessionResponse {
  classInfo: {
    id: string;
    class_name: string;
    subject_name: string;
    attendance_threshold: number;
  };
  actorRole: 'teacher' | 'monitor';
  authorized: boolean;
  authorizationWarning: string | null;
  session: AttendanceSession | null;
  students: Array<{
    id: string;
    full_name: string;
    email: string;
    roll_number: string | null;
    record_id: string | null;
    status: AttendanceStatus;
    isSelf: boolean;
  }>;
}

export function MarkAttendancePage({ mode }: { mode: 'teacher' | 'monitor' }) {
  const { profile, monitorAssignments } = useAuth();
  const {
    isOnline,
    isSyncing,
    pendingSessions,
    saveSessionLocally,
    syncSessionById,
    syncAllPending,
    discardLocalSession,
  } = useOfflineSync();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const initialClassId = searchParams.get('classId') || '';
  const initialDateParam = searchParams.get('date') || '';
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(initialDateParam)
    ? initialDateParam
    : todayIsoDate();
  const [selectedClassId, setSelectedClassId] = useState(initialClassId);
  const [attendanceDate, setAttendanceDate] = useState(initialDate);
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [draftRecords, setDraftRecords] = useState<
    Array<OfflineAttendanceRecord & { isSelf?: boolean }>
  >([]);
  const [savedLocallyAt, setSavedLocallyAt] = useState<string | null>(null);
  const [offlineRosterFallback, setOfflineRosterFallback] = useState(false);

  // Load available classes for teacher or monitor
  const { data: classesData } = useQuery({
    queryKey: ['classes', mode],
    queryFn: () => apiFetch<{ classes: ClassItem[] }>('/api/classes'),
    enabled: isOnline,
  });

  const availableClasses = useMemo(() => {
    if (mode === 'teacher') {
      return (classesData?.classes || []).map((c) => ({
        id: c.id,
        class_name: c.class_name,
        subject_name: c.subject_name,
        class_code: c.class_code,
        section: c.section,
      }));
    }
    return monitorAssignments
      .filter((m) => m.is_active)
      .map((m) => ({
        id: m.class_id,
        class_name: m.classes.class_name,
        subject_name: m.classes.subject_name,
        class_code: m.classes.class_code,
        section: m.classes.section,
      }));
  }, [classesData, mode, monitorAssignments]);

  useEffect(() => {
    if (!selectedClassId && availableClasses.length > 0) {
      setSelectedClassId(availableClasses[0].id);
    }
  }, [availableClasses, selectedClassId]);

  const currentClass = availableClasses.find((c) => c.id === selectedClassId);

  const monitorAssignment = useMemo(() => {
    if (mode !== 'monitor' || !selectedClassId) return null;
    return monitorAssignments.find((m) => m.class_id === selectedClassId) || null;
  }, [mode, monitorAssignments, selectedClassId]);

  const monitorAuthorizedNow = useMemo(() => {
    if (mode === 'teacher') return true;
    const del = monitorAssignment?.activeDelegation;
    if (!del || !del.is_active) return false;
    const now = new Date().toISOString();
    const inWindow = now >= del.start_time && now <= del.end_time;
    const matchesDate =
      del.delegation_type !== 'single_session' || !del.target_date || del.target_date === attendanceDate;
    return inWindow && matchesDate;
  }, [attendanceDate, mode, monitorAssignment]);

  const { data: sessionData, isLoading: loadingSession, error: sessionError } = useQuery({
    queryKey: ['attendance-session', selectedClassId, attendanceDate],
    queryFn: async () => {
      const res = await apiFetch<SessionResponse>(
        `/api/attendance/session?classId=${selectedClassId}&date=${attendanceDate}`
      );
      // Cache roster in Dexie for offline attendance marking
      await offlineDb.cachedRosters.put({
        class_id: selectedClassId,
        class_name: res.classInfo.class_name,
        subject_name: res.classInfo.subject_name,
        class_code: currentClass?.class_code || '',
        section: currentClass?.section || '',
        students: res.students.map((s) => ({
          id: s.id,
          full_name: s.full_name,
          email: s.email,
          roll_number: s.roll_number,
          isSelf: s.isSelf,
        })),
        updatedAt: new Date().toISOString(),
      });
      return res;
    },
    enabled: Boolean(selectedClassId && attendanceDate && isOnline),
    retry: false,
  });

  // Hydrate draft from local IndexedDB first if pending/saved locally, else from Supabase session
  useEffect(() => {
    let active = true;
    async function loadDraft() {
      if (!selectedClassId || !attendanceDate) return;
      const syncKey = `${selectedClassId}_${attendanceDate}`;
      const localPending = await offlineDb.pendingAttendance
        .where('syncKey')
        .equals(syncKey)
        .first();

      if (localPending && localPending.syncStatus !== 'synced') {
        if (!active) return;
        setDraftRecords(
          localPending.records.map((r) => ({
            ...r,
            isSelf: r.student_id === profile?.id,
          }))
        );
        setNotes(localPending.notes || '');
        setSavedLocallyAt(localPending.updatedAt);
        setOfflineRosterFallback(false);
        return;
      }

      if (sessionData) {
        if (!active) return;
        setDraftRecords(
          sessionData.students.map((s) => ({
            student_id: s.id,
            full_name: s.full_name,
            roll_number: s.roll_number,
            status: s.status,
            isSelf: s.isSelf,
          }))
        );
        setNotes(sessionData.session?.notes || '');
        setSavedLocallyAt(null);
        setOfflineRosterFallback(false);
        return;
      }

      // Offline fallback from cachedRosters
      if (!isOnline) {
        const cached = await offlineDb.cachedRosters.get(selectedClassId);
        if (cached && active) {
          setDraftRecords(
            cached.students.map((s) => ({
              student_id: s.id,
              full_name: s.full_name,
              roll_number: s.roll_number,
              status: 'present',
              isSelf: s.id === profile?.id,
            }))
          );
          setOfflineRosterFallback(true);
        }
      }
    }

    loadDraft();
    return () => {
      active = false;
    };
  }, [selectedClassId, attendanceDate, sessionData, isOnline, profile?.id]);

  const existingSessionLockedForMonitor =
    mode === 'monitor' &&
    Boolean(sessionData?.session) &&
    (sessionData?.session?.marked_by_role === 'teacher' ||
      sessionData?.session?.status === 'finalized' ||
      sessionData?.session?.status === 'approved');

  const persistLocalDraft = async (
    nextRecords: Array<OfflineAttendanceRecord & { isSelf?: boolean }>,
    nextNotes = notes
  ) => {
    if (!profile || !selectedClassId || !currentClass) return null;
    const saved = await saveSessionLocally({
      syncKey: `${selectedClassId}_${attendanceDate}`,
      class_id: selectedClassId,
      class_name: currentClass.class_name,
      subject_name: currentClass.subject_name,
      attendance_date: attendanceDate,
      actor_id: profile.id,
      actor_role: mode,
      notes: nextNotes,
      records: nextRecords.map(({ student_id, full_name, roll_number, status }) => ({
        student_id,
        full_name,
        roll_number,
        status,
      })),
    });
    setSavedLocallyAt(saved.updatedAt);
    return saved;
  };

  const handleStatusChange = async (studentId: string, status: AttendanceStatus) => {
    if (mode === 'monitor' && studentId === profile?.id) {
      toast.error('Class monitors cannot modify their own attendance status.');
      return;
    }
    const updated = draftRecords.map((r) =>
      r.student_id === studentId ? { ...r, status } : r
    );
    setDraftRecords(updated);
    await persistLocalDraft(updated);
  };

  const handleBulkMark = async (status: AttendanceStatus) => {
    const updated = draftRecords.map((r) =>
      mode === 'monitor' && r.isSelf ? r : { ...r, status }
    );
    setDraftRecords(updated);
    await persistLocalDraft(updated);
    toast.success(`Marked eligible students as ${status} (Saved Locally).`);
  };

  const handleSaveAndSync = async () => {
    if (!selectedClassId || draftRecords.length === 0) return;

    const saved = await persistLocalDraft(draftRecords, notes);
    if (!saved?.id) return;

    if (!isOnline) {
      toast.warning('Offline mode: Attendance saved locally in IndexedDB and queued for sync.');
      return;
    }

    const ok = await syncSessionById(saved.id);
    if (ok) {
      toast.success('Attendance saved locally and synchronized with Supabase.');
      queryClient.invalidateQueries({ queryKey: ['attendance-session', selectedClassId, attendanceDate] });
      queryClient.invalidateQueries({ queryKey: ['attendance-matrix'] });
    } else {
      toast.warning(
        'Saved locally in IndexedDB. Synchronization did not complete—preserved in sync queue.'
      );
    }
  };

  const counts = useMemo(() => {
    return {
      total: draftRecords.length,
      present: draftRecords.filter((r) => r.status === 'present').length,
      absent: draftRecords.filter((r) => r.status === 'absent').length,
      late: draftRecords.filter((r) => r.status === 'late').length,
      excused: draftRecords.filter((r) => r.status === 'excused').length,
    };
  }, [draftRecords]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return draftRecords.filter((r) => {
      const matchesStatus = statusFilter === 'all' || r.status === statusFilter;
      const matchesSearch =
        !q ||
        r.full_name.toLowerCase().includes(q) ||
        (r.roll_number || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [draftRecords, search, statusFilter]);

  const exportLocalJsonBackup = (session: (typeof pendingSessions)[number]) => {
    const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `offline_attendance_${session.class_id}_${session.attendance_date}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const isMarkingDisabled =
    (mode === 'monitor' && !monitorAuthorizedNow && isOnline) ||
    existingSessionLockedForMonitor;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {mode === 'monitor' ? 'Mark Class Attendance (Monitor)' : 'Mark Attendance'}
          </h1>
          <p className="text-sm text-muted-foreground">
            Changes save automatically to IndexedDB and synchronize safely with Supabase.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {savedLocallyAt && (
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              <Check className="h-3.5 w-3.5" />
              Saved Locally · {new Date(savedLocallyAt).toLocaleTimeString()}
            </span>
          )}
          <Button
            onClick={handleSaveAndSync}
            disabled={isMarkingDisabled || draftRecords.length === 0 || isSyncing}
          >
            <Save className="h-4 w-4" />
            {isOnline ? 'Save & Synchronize' : 'Save Locally (Offline)'}
          </Button>
        </div>
      </div>

      {/* Monitor Permission Alert */}
      {mode === 'monitor' && !monitorAuthorizedNow && (
        <Card className="border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25">
          <CardContent className="py-4 flex items-center gap-3 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>
              Your attendance marking permissions are currently inactive. Please contact your teacher.
            </span>
          </CardContent>
        </Card>
      )}

      {existingSessionLockedForMonitor && (
        <Card className="border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25">
          <CardContent className="py-4 flex items-center gap-3 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>
              An approved or teacher-marked attendance session already exists for this date. Duplicate or finalized sessions cannot be overwritten by a monitor.
            </span>
          </CardContent>
        </Card>
      )}

      {!isOnline && (
        <Card className="border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25">
          <CardContent className="py-3 flex items-center gap-3 text-xs text-amber-900 dark:text-amber-200">
            <CloudOff className="h-4 w-4 shrink-0" />
            <span>
              Offline mode active. {offlineRosterFallback ? 'Using cached class roster from IndexedDB. ' : ''}
              All attendance marks are stored locally and will synchronize automatically when internet connectivity returns.
            </span>
          </CardContent>
        </Card>
      )}

      {/* Class, Subject & Date Selector */}
      <Card>
        <CardContent className="pt-5 grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="space-y-1.5 md:col-span-2">
            <Label>Class & Subject</Label>
            <Select value={selectedClassId} onValueChange={setSelectedClassId}>
              <SelectTrigger>
                <SelectValue placeholder="Select a class" />
              </SelectTrigger>
              <SelectContent>
                {availableClasses.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.class_code} · {c.subject_name} — {c.class_name} (Sec {c.section})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="attendance-date">Attendance Date</Label>
            <Input
              id="attendance-date"
              type="date"
              value={attendanceDate}
              onChange={(e) => setAttendanceDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="session-notes">Session Topic / Notes</Label>
            <Input
              id="session-notes"
              placeholder="Optional lecture note..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isMarkingDisabled}
            />
          </div>
        </CardContent>
      </Card>

      {/* Summary Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total Students', value: counts.total, cls: 'text-foreground' },
          { label: 'Present', value: counts.present, cls: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Absent', value: counts.absent, cls: 'text-destructive' },
          { label: 'Late', value: counts.late, cls: 'text-amber-600 dark:text-amber-400' },
          { label: 'Excused', value: counts.excused, cls: 'text-muted-foreground' },
        ].map((item) => (
          <Card key={item.label}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className={`text-2xl font-mono font-bold tabular-nums mt-1 ${item.cls}`}>
                {item.value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Controls & Student List */}
      <Card>
        <CardHeader className="pb-3 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isMarkingDisabled || draftRecords.length === 0}
                onClick={() => handleBulkMark('present')}
              >
                <CheckCheck className="h-4 w-4" />
                Mark All Present
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isMarkingDisabled || draftRecords.length === 0}
                onClick={() => handleBulkMark('absent')}
              >
                <UserX className="h-4 w-4" />
                Mark All Absent
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                <Input
                  placeholder="Search student..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 h-9 w-full sm:w-56"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-secondary rounded-md overflow-x-auto">
                {(['all', 'present', 'absent', 'late', 'excused'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded capitalize cursor-pointer whitespace-nowrap ${
                      statusFilter === st
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {loadingSession && isOnline ? (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : sessionError && isOnline && !draftRecords.length ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {(sessionError as Error).message}
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {draftRecords.length === 0
                ? 'No enrolled students found for this class.'
                : 'No students match your search or status filter.'}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filteredRecords.map((stu) => {
                const selfLocked = mode === 'monitor' && stu.isSelf;
                const rowDisabled = isMarkingDisabled || selfLocked;

                return (
                  <div
                    key={stu.student_id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">
                        {stu.full_name}
                        {selfLocked && (
                          <span className="ml-2 text-xs font-normal text-muted-foreground">
                            (Monitor · Self-marking locked)
                          </span>
                        )}
                      </p>
                      <p className="text-xs font-mono text-muted-foreground">
                        {stu.roll_number || 'No Roll Number'}
                      </p>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-center">
                      {(
                        [
                          {
                            value: 'present',
                            label: 'Present',
                            activeCls:
                              'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700',
                          },
                          {
                            value: 'absent',
                            label: 'Absent',
                            activeCls: 'bg-destructive text-white border-destructive',
                          },
                          {
                            value: 'late',
                            label: 'Late',
                            activeCls: 'bg-amber-600 text-white border-amber-600',
                          },
                          {
                            value: 'excused',
                            label: 'Excused',
                            activeCls: 'bg-slate-600 text-white border-slate-600',
                          },
                        ] as const
                      ).map((opt) => {
                        const isActive = stu.status === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={rowDisabled}
                            onClick={() => handleStatusChange(stu.student_id, opt.value)}
                            className={`h-9 sm:h-8 px-3 rounded-md border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isActive
                                ? opt.activeCls
                                : 'border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pending Offline Sync Queue */}
      {pendingSessions.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-4">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Clock className="h-4 w-4 text-primary" />
                Offline Synchronization Queue ({pendingSessions.length})
              </CardTitle>
              <CardDescription>
                Records saved in IndexedDB awaiting confirmation from Supabase. Failed or expired sessions are never discarded automatically.
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={!isOnline || isSyncing}
              onClick={() => syncAllPending(false)}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              Sync All
            </Button>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {pendingSessions.map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">
                    {item.class_name} · {item.subject_name} ({item.attendance_date})
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {item.records.length} students · Updated {formatDateTime(item.updatedAt)} · Status:{' '}
                    <span
                      className={
                        item.syncStatus === 'delegation_expired' || item.syncStatus === 'error'
                          ? 'text-destructive font-medium'
                          : 'text-amber-600 dark:text-amber-400 font-medium'
                      }
                    >
                      {item.syncStatus.replace('_', ' ')}
                    </span>
                  </p>
                  {item.lastError && (
                    <p className="text-xs text-destructive">{item.lastError}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!isOnline || isSyncing}
                    onClick={() => item.id && syncSessionById(item.id)}
                  >
                    Retry Sync
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => exportLocalJsonBackup(item)}
                    title="Export local backup"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => item.id && discardLocalSession(item.id)}
                    title="Discard local draft"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
