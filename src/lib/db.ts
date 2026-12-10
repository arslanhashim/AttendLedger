import Dexie, { type EntityTable } from 'dexie';
import type { AttendanceStatus } from '../types';

export interface OfflineAttendanceRecord {
  student_id: string;
  full_name: string;
  roll_number: string | null;
  status: AttendanceStatus;
}

export interface PendingAttendanceSession {
  id?: number;
  syncKey: string; // `${class_id}_${attendance_date}`
  clientSyncId: string;
  class_id: string;
  class_name: string;
  subject_name: string;
  attendance_date: string;
  actor_id: string;
  actor_role: 'teacher' | 'monitor';
  notes: string;
  records: OfflineAttendanceRecord[];
  syncStatus: 'pending' | 'syncing' | 'synced' | 'error' | 'delegation_expired';
  retryCount: number;
  lastError?: string;
  updatedAt: string;
  syncedAt?: string;
}

export interface CachedClassRoster {
  class_id: string;
  class_name: string;
  subject_name: string;
  class_code: string;
  section: string;
  students: Array<{
    id: string;
    full_name: string;
    email: string;
    roll_number: string | null;
    isSelf?: boolean;
  }>;
  updatedAt: string;
}

class SmartAttendanceDB extends Dexie {
  pendingAttendance!: EntityTable<PendingAttendanceSession, 'id'>;
  cachedRosters!: EntityTable<CachedClassRoster, 'class_id'>;

  constructor() {
    super('SmartClassroomAttendanceDB');
    this.version(1).stores({
      pendingAttendance: '++id, &syncKey, class_id, attendance_date, actor_id, syncStatus, updatedAt',
      cachedRosters: '&class_id, updatedAt',
    });
  }
}

export const offlineDb = new SmartAttendanceDB();
