export type UserRole = 'teacher' | 'student';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';
export type SessionStatus = 'pending_review' | 'approved' | 'flagged' | 'finalized';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  roll_number: string | null;
  registration_number: string | null;
  department: string | null;
}

export interface MonitorAssignment {
  id: string;
  class_id: string;
  student_id: string;
  is_active: boolean;
  created_at: string;
  classes: {
    id: string;
    class_name: string;
    subject_name: string;
    class_code: string;
    semester: string;
    section: string;
    teacher_id: string;
    profiles?: {
      full_name: string;
      email: string;
    };
  };
  activeDelegation?: AttendanceDelegation | null;
  delegations?: AttendanceDelegation[];
}

export interface AttendanceDelegation {
  id: string;
  class_id: string;
  teacher_id: string;
  monitor_id: string;
  delegation_type: 'single_session' | 'scheduled';
  target_date: string | null;
  is_active: boolean;
  start_time: string;
  end_time: string;
  created_at: string;
  profiles?: {
    id: string;
    full_name: string;
    roll_number: string | null;
    email?: string;
  };
  classes?: {
    id: string;
    class_name: string;
    subject_name: string;
    class_code: string;
  };
}

export interface ClassItem {
  id: string;
  teacher_id: string;
  class_name: string;
  subject_name: string;
  class_code: string;
  semester: string;
  academic_year: string;
  section: string;
  description: string;
  attendance_threshold: number;
  created_at: string;
  updated_at: string;
  studentCount?: number;
  sessionCount?: number;
  avgAttendance?: number;
  activeMonitor?: {
    class_id: string;
    student_id: string;
    is_active: boolean;
    profiles?: { full_name: string; roll_number: string | null };
  } | null;
  // Student fields
  teacherName?: string;
  teacherEmail?: string;
  totalSessions?: number;
  recordedSessions?: number;
  presentCount?: number;
  lateCount?: number;
  absentCount?: number;
  excusedCount?: number;
  attendancePercentage?: number;
  isMonitor?: boolean;
}

export interface EnrolledStudent {
  id: string;
  enrollment_id?: string;
  enrollment_date?: string;
  full_name: string;
  email: string;
  roll_number: string | null;
  registration_number: string | null;
  stats?: {
    present: number;
    late: number;
    absent: number;
    excused: number;
    total: number;
    percentage: number;
  };
}

export interface StudentInvitation {
  id: string;
  class_id: string;
  full_name: string;
  email: string | null;
  roll_number: string;
  registration_number: string | null;
  status: 'pending' | 'claimed' | 'revoked';
  created_at: string;
  classes?: {
    id: string;
    class_name: string;
    subject_name: string;
    class_code: string;
    section: string;
  };
}

export interface AttendanceSession {
  id: string;
  class_id: string;
  teacher_id: string;
  attendance_date: string;
  marked_by: string;
  marked_by_role: 'teacher' | 'monitor';
  status: SessionStatus;
  notes: string | null;
  created_at: string;
  classes?: {
    id?: string;
    class_name: string;
    subject_name: string;
    class_code: string;
    section?: string;
  };
  profiles?: {
    id?: string;
    full_name: string;
    role?: string;
  };
  counts?: {
    total: number;
    present: number;
    absent: number;
    late: number;
    excused: number;
  };
}

export interface AttendanceHistoryRecord {
  id: string;
  session_id: string;
  class_id: string;
  student_id: string;
  status: AttendanceStatus;
  updated_at: string;
  profiles?: {
    id: string;
    full_name: string;
    roll_number: string | null;
    email: string;
  };
  classes?: {
    id: string;
    class_name: string;
    subject_name: string;
    class_code: string;
    section: string;
  };
  attendance_sessions: {
    id: string;
    attendance_date: string;
    marked_by: string;
    marked_by_role: 'teacher' | 'monitor';
    status: SessionStatus;
    notes: string | null;
    profiles?: {
      full_name: string;
    };
  };
}

export interface AuditLogEntry {
  id: string;
  attendance_record_id: string;
  changed_by: string;
  old_status: AttendanceStatus | null;
  new_status: AttendanceStatus;
  reason: string | null;
  changed_at: string;
  profiles?: {
    id: string;
    full_name: string;
    role: string;
  };
}

export interface NotificationItem {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'alert';
  is_read: boolean;
  created_at: string;
}

export interface SupabaseConfigStatus {
  supabaseUrlConfigured: boolean;
  supabaseUrlValid?: boolean;
  supabaseHost?: string | null;
  supabaseAnonKeyConfigured: boolean;
  serviceRoleConfigured: boolean;
  serviceRoleValid?: boolean;
  ready: boolean;
  schemaReady: boolean;
  dbError: string | null;
}

export interface AttendanceMatrixSession {
  id: string;
  attendance_date: string;
  dateLabel: string;
  dayLabel: string;
  marked_by_role: 'teacher' | 'monitor';
  status: SessionStatus;
  notes: string | null;
}

export interface AttendanceMatrixRow {
  serialNumber: number;
  studentId: string;
  regNo: string;
  rollNumber: string | null;
  registrationNumber: string | null;
  studentName: string;
  email: string;
  marks: Record<string, { recordId: string; status: AttendanceStatus }>;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  leaveCount: number;
  totalMarked: number;
  percentage: number;
  belowThreshold: boolean;
}

export interface AttendanceMatrixResponse {
  classInfo: {
    id: string;
    teacher_id: string;
    class_name: string;
    subject_name: string;
    class_code: string;
    semester: string;
    academic_year: string;
    section: string;
    attendance_threshold: number;
  };
  canEdit: boolean;
  sessions: AttendanceMatrixSession[];
  rows: AttendanceMatrixRow[];
}
