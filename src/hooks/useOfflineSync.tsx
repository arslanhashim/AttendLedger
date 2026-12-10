import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError, apiFetch } from '../lib/api';
import { offlineDb, type PendingAttendanceSession } from '../lib/db';
import { useAuth } from './useAuth';

interface OfflineSyncContextValue {
  isOnline: boolean;
  isSyncing: boolean;
  pendingSessions: PendingAttendanceSession[];
  pendingCount: number;
  expiredCount: number;
  saveSessionLocally: (
    payload: Omit<
      PendingAttendanceSession,
      'id' | 'syncStatus' | 'retryCount' | 'updatedAt' | 'clientSyncId'
    >
  ) => Promise<PendingAttendanceSession>;
  syncSessionById: (id: number) => Promise<boolean>;
  syncAllPending: (silent?: boolean) => Promise<void>;
  discardLocalSession: (id: number) => Promise<void>;
}

const OfflineSyncContext = createContext<OfflineSyncContextValue | null>(null);

export function OfflineSyncProvider({ children }: { children: React.ReactNode }) {
  const { profile, session } = useAuth();
  const queryClient = useQueryClient();
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const syncingRef = useRef(false);

  const pendingSessions =
    useLiveQuery(async () => {
      if (!profile) return [];
      const rows = await offlineDb.pendingAttendance
        .where('actor_id')
        .equals(profile.id)
        .toArray();
      return rows.filter((r) => r.syncStatus !== 'synced');
    }, [profile?.id]) || [];

  const pendingCount = pendingSessions.length;
  const expiredCount = pendingSessions.filter(
    (s) => s.syncStatus === 'delegation_expired'
  ).length;

  const saveSessionLocally = useCallback(
    async (
      payload: Omit<
        PendingAttendanceSession,
        'id' | 'syncStatus' | 'retryCount' | 'updatedAt' | 'clientSyncId'
      >
    ) => {
      const existing = await offlineDb.pendingAttendance
        .where('syncKey')
        .equals(payload.syncKey)
        .first();

      const nextRecord: PendingAttendanceSession = {
        ...payload,
        id: existing?.id,
        clientSyncId: existing?.clientSyncId || crypto.randomUUID(),
        syncStatus: 'pending',
        retryCount: 0,
        lastError: undefined,
        updatedAt: new Date().toISOString(),
      };

      if (existing?.id) {
        await offlineDb.pendingAttendance.put(nextRecord);
      } else {
        const newId = await offlineDb.pendingAttendance.add(nextRecord);
        nextRecord.id = newId;
      }

      return nextRecord;
    },
    []
  );

  const syncSessionById = useCallback(
    async (id: number): Promise<boolean> => {
      if (!navigator.onLine || !session) return false;
      const item = await offlineDb.pendingAttendance.get(id);
      if (!item || item.syncStatus === 'synced') return true;

      await offlineDb.pendingAttendance.update(id, { syncStatus: 'syncing' });

      try {
        await apiFetch('/api/attendance/sync', {
          method: 'POST',
          body: JSON.stringify({
            class_id: item.class_id,
            attendance_date: item.attendance_date,
            notes: item.notes,
            client_sync_id: item.clientSyncId,
            records: item.records.map((r) => ({
              student_id: r.student_id,
              status: r.status,
            })),
          }),
        });

        await offlineDb.pendingAttendance.update(id, {
          syncStatus: 'synced',
          syncedAt: new Date().toISOString(),
          lastError: undefined,
        });

        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['sessions'] });
        queryClient.invalidateQueries({ queryKey: ['history'] });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        return true;
      } catch (err) {
        const isExpired =
          err instanceof ApiError && err.code === 'DELEGATION_EXPIRED';
        const message =
          err instanceof Error ? err.message : 'Failed to synchronize session.';

        // Never discard local records on failure or expired monitor delegation
        await offlineDb.pendingAttendance.update(id, {
          syncStatus: isExpired ? 'delegation_expired' : 'error',
          retryCount: (item.retryCount || 0) + 1,
          lastError: message,
        });

        return false;
      }
    },
    [queryClient, session]
  );

  const syncAllPending = useCallback(
    async (silent = false) => {
      if (syncingRef.current || !navigator.onLine || !profile || !session) return;

      const items = await offlineDb.pendingAttendance
        .where('actor_id')
        .equals(profile.id)
        .toArray();
      const queue = items.filter(
        (i) => i.syncStatus === 'pending' || i.syncStatus === 'error'
      );

      if (queue.length === 0) {
        if (!silent) toast.info('No pending local sessions to synchronize.');
        return;
      }

      syncingRef.current = true;
      setIsSyncing(true);

      let successCount = 0;
      let expiredBlocked = 0;
      let errorCount = 0;

      try {
        for (const item of queue) {
          if (!item.id) continue;
          const ok = await syncSessionById(item.id);
          if (ok) {
            successCount += 1;
          } else {
            const refreshed = await offlineDb.pendingAttendance.get(item.id);
            if (refreshed?.syncStatus === 'delegation_expired') {
              expiredBlocked += 1;
            } else {
              errorCount += 1;
            }
          }
        }

        if (!silent || successCount > 0 || expiredBlocked > 0) {
          if (successCount > 0) {
            toast.success(
              `Synchronized ${successCount} attendance ${successCount === 1 ? 'session' : 'sessions'} to Supabase.`
            );
          }
          if (expiredBlocked > 0) {
            toast.warning(
              `${expiredBlocked} pending ${expiredBlocked === 1 ? 'session was' : 'sessions were'} preserved locally because monitor delegation expired. Ask your teacher to re-authorize or review.`
            );
          }
          if (errorCount > 0) {
            toast.error(
              `${errorCount} ${errorCount === 1 ? 'session' : 'sessions'} failed to sync and remain saved locally for retry.`
            );
          }
        }
      } finally {
        syncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [profile, session, syncSessionById]
  );

  const discardLocalSession = useCallback(async (id: number) => {
    await offlineDb.pendingAttendance.delete(id);
    toast.success('Local pending record removed.');
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      toast.info('Connection restored. Checking pending offline attendance...');
      syncAllPending(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
      toast.warning('You are offline. Attendance will be saved locally in IndexedDB.');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncAllPending]);

  return (
    <OfflineSyncContext.Provider
      value={{
        isOnline,
        isSyncing,
        pendingSessions,
        pendingCount,
        expiredCount,
        saveSessionLocally,
        syncSessionById,
        syncAllPending,
        discardLocalSession,
      }}
    >
      {children}
    </OfflineSyncContext.Provider>
  );
}

export function useOfflineSync() {
  const ctx = useContext(OfflineSyncContext);
  if (!ctx) throw new Error('useOfflineSync must be used inside OfflineSyncProvider');
  return ctx;
}
