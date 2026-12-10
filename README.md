# Smart Classroom Attendance Management System (AttendLedger)

A full-stack university and college classroom attendance management platform featuring Supabase PostgreSQL + Auth + Row Level Security, a Node.js + Express REST API, offline-first attendance via Dexie.js (IndexedDB), Class Monitor (CR) time-bound delegation, and SheetJS Excel import/export.

## Architecture Overview

- **Frontend (`/src`)**: React 19, Vite, TypeScript, Tailwind CSS v4, Shadcn/UI (Radix primitives), TanStack Query, React Router DOM, React Hook Form + Zod, Recharts, Dexie.js, SheetJS (`xlsx`), Sonner.
- **Backend (`/backend` & `/server.ts`)**: Node.js, Express, TypeScript, Supabase Admin SDK (`@supabase/supabase-js`) with JWT verification, role/delegation middleware, transactional RPC synchronization, and multi-worksheet `.xlsx` generation.
- **Database (`/supabase`)**: PostgreSQL schema (`/supabase/migrations/001_initial_schema.sql`) with normalized tables, constraints, triggers, transactional `sync_attendance_session` function, and strict RLS policies.

## 1. Environment Setup

Copy `.env.example` to `.env` (or configure the keys in AI Studio Secrets):

```env
PORT=3000
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-supabase-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
```

> **Security Note:** Never prefix `SUPABASE_SERVICE_ROLE_KEY` with `VITE_` or expose it in client code.

## 2. Supabase Database Setup

1. Create a new project in [Supabase](https://supabase.com).
2. Open the **SQL Editor** in your Supabase dashboard.
3. Paste and run `/supabase/migrations/001_initial_schema.sql`.
4. (Optional) Under **Authentication -> Providers -> Email**, configure email confirmation behavior as needed for local testing.
5. Register your initial Teacher and Student test accounts in the app (`/register`), then run `/supabase/seed.sql` in the SQL Editor to populate sample courses, enrollments, monitor assignments, and attendance sessions.

## 3. Running Locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm start
```

## 4. Key Implemented Workflows & Verification Checklist

1. **Teacher & Student Registration / Login / Password Reset**: Role locked in `profiles` via PostgreSQL trigger (`prevent_role_self_change`).
2. **Class & Subject Management**: Create, edit, delete classes, search/filter by semester, configure attendance thresholds (default `75%`).
3. **Student Management & Bulk Excel/CSV Import**:
   - Individual addition and Excel/CSV import (`.xlsx`, `.xls`, `.csv`).
   - Downloadable Excel template (`Student Name`, `Roll Number`, `Email`, `Registration Number`).
   - Column mapping, duplicate roll/email detection, error report download, and automatic account-claim enrollment (`student_invitations`) when students register.
4. **Class Monitor (CR) & Delegation**:
   - Assign/change/remove monitor (max one active monitor per class enforced by partial unique index).
   - Temporary single-session or scheduled start/end time delegation enforced on both Express middleware and PostgreSQL RLS.
   - Monitors cannot modify their own status, edit finalized sessions, or access teacher-only tools.
5. **Offline-First Attendance & Sync**:
   - Marks save automatically to IndexedDB (`SmartClassroomAttendanceDB`) via Dexie.js.
   - Auto-syncs when internet connectivity returns and supports manual retry.
   - Expired monitor delegations preserve pending records locally rather than silently discarding them.
6. **Attendance Formula & Audit Trail**:
   - `Attendance Percentage = (Present + Late) / (Total Sessions - Excused Sessions) * 100`
   - Teacher edits create immutable rows in `attendance_audit_logs`.
7. **Excel Exports**:
   - Daily, Monthly, Individual Student, Complete Class, Custom Date Range, and Semester reports with `Summary`, `Date Matrix`, and `Sessions` sheets.
