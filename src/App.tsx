import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { SetupRequiredView } from './components/SetupRequiredView';
import { AppLayout } from './components/layout/AppLayout';
import { Skeleton } from './components/ui/skeleton';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { OfflineSyncProvider } from './hooks/useOfflineSync';
import { isClientSupabaseConfigured } from './lib/supabase';
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { MarkAttendancePage } from './pages/shared/MarkAttendancePage';
import { NotificationsPage } from './pages/shared/NotificationsPage';
import { ProfileSettingsPage } from './pages/shared/ProfileSettingsPage';
import { StudentAttendancePage } from './pages/student/StudentAttendancePage';
import { StudentClassesPage } from './pages/student/StudentClassesPage';
import { StudentDashboardPage } from './pages/student/StudentDashboardPage';
import { StudentHistoryPage } from './pages/student/StudentHistoryPage';
import { StudentMonitorPage } from './pages/student/StudentMonitorPage';
import { TeacherClassDetailPage } from './pages/teacher/TeacherClassDetailPage';
import { TeacherClassesPage } from './pages/teacher/TeacherClassesPage';
import { TeacherDashboardPage } from './pages/teacher/TeacherDashboardPage';
import { TeacherHistoryPage } from './pages/teacher/TeacherHistoryPage';
import { TeacherMonitorsPage } from './pages/teacher/TeacherMonitorsPage';
import { TeacherReportsPage } from './pages/teacher/TeacherReportsPage';
import { TeacherStudentsPage } from './pages/teacher/TeacherStudentsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function FullPageLoader() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
      </div>
    </div>
  );
}

function RoleHomeRedirect() {
  const { session, profile, profileError, refreshProfile, signOut, loading } = useAuth();
  if (loading) return <FullPageLoader />;
  if (!session) return <Navigate to="/login" replace />;
  if (!profile) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 space-y-4">
          <h2 className="text-lg font-semibold">Unable to Load User Profile</h2>
          <p className="text-sm text-muted-foreground">
            {profileError || 'Your session is active, but your profile could not be retrieved from the server.'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => refreshProfile()}
              className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => signOut()}
              className="px-4 py-2 rounded-md border border-border bg-card text-foreground text-sm font-medium cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }
  return <Navigate to={profile.role === 'teacher' ? '/teacher' : '/student'} replace />;
}

function ProtectedRoute({
  allowedRole,
  requireMonitor = false,
  children,
}: {
  allowedRole: 'teacher' | 'student';
  requireMonitor?: boolean;
  children: React.ReactNode;
}) {
  const { session, profile, isMonitor, loading } = useAuth();

  if (loading) return <FullPageLoader />;
  if (!session || !profile) return <Navigate to="/login" replace />;

  if (profile.role !== allowedRole) {
    return <Navigate to={profile.role === 'teacher' ? '/teacher' : '/student'} replace />;
  }

  if (requireMonitor && !isMonitor) {
    return <Navigate to="/student" replace />;
  }

  return <AppLayout>{children}</AppLayout>;
}

function AppRoutes() {
  const { loading, configStatus, refreshConfigStatus, session, profile } = useAuth();

  if (loading) {
    return <FullPageLoader />;
  }

  // Show transparent setup guide if Supabase credentials or database schema are not yet configured
  if (
    !isClientSupabaseConfigured ||
    (configStatus && (!configStatus.ready || !configStatus.schemaReady))
  ) {
    return (
      <SetupRequiredView
        configStatus={configStatus}
        clientConfigured={isClientSupabaseConfigured}
        onRetry={refreshConfigStatus}
      />
    );
  }

  return (
    <Routes>
      <Route path="/" element={<RoleHomeRedirect />} />
      <Route
        path="/login"
        element={session && profile ? <RoleHomeRedirect /> : <LoginPage />}
      />
      <Route
        path="/register"
        element={session && profile ? <RoleHomeRedirect /> : <RegisterPage />}
      />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      {/* Teacher Routes */}
      <Route
        path="/teacher"
        element={
          <ProtectedRoute allowedRole="teacher">
            <TeacherDashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/classes"
        element={
          <ProtectedRoute allowedRole="teacher">
            <TeacherClassesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/classes/:id"
        element={
          <ProtectedRoute allowedRole="teacher">
            <TeacherClassDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/students"
        element={
          <ProtectedRoute allowedRole="teacher">
            <TeacherStudentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/attendance"
        element={
          <ProtectedRoute allowedRole="teacher">
            <MarkAttendancePage mode="teacher" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/history"
        element={
          <ProtectedRoute allowedRole="teacher">
            <TeacherHistoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/monitors"
        element={
          <ProtectedRoute allowedRole="teacher">
            <TeacherMonitorsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/reports"
        element={
          <ProtectedRoute allowedRole="teacher">
            <TeacherReportsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/notifications"
        element={
          <ProtectedRoute allowedRole="teacher">
            <NotificationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/teacher/settings"
        element={
          <ProtectedRoute allowedRole="teacher">
            <ProfileSettingsPage section="settings" />
          </ProtectedRoute>
        }
      />

      {/* Student Routes */}
      <Route
        path="/student"
        element={
          <ProtectedRoute allowedRole="student">
            <StudentDashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/classes"
        element={
          <ProtectedRoute allowedRole="student">
            <StudentClassesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/attendance"
        element={
          <ProtectedRoute allowedRole="student">
            <StudentAttendancePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/history"
        element={
          <ProtectedRoute allowedRole="student">
            <StudentHistoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/notifications"
        element={
          <ProtectedRoute allowedRole="student">
            <NotificationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/profile"
        element={
          <ProtectedRoute allowedRole="student">
            <ProfileSettingsPage section="profile" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/settings"
        element={
          <ProtectedRoute allowedRole="student">
            <ProfileSettingsPage section="settings" />
          </ProtectedRoute>
        }
      />

      {/* Student Class Monitor Routes */}
      <Route
        path="/student/monitor"
        element={
          <ProtectedRoute allowedRole="student" requireMonitor>
            <StudentMonitorPage tab="overview" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/monitor/mark"
        element={
          <ProtectedRoute allowedRole="student" requireMonitor>
            <MarkAttendancePage mode="monitor" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/monitor/delegations"
        element={
          <ProtectedRoute allowedRole="student" requireMonitor>
            <StudentMonitorPage tab="delegations" />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <OfflineSyncProvider>
          <BrowserRouter>
            <AppRoutes />
            <Toaster position="top-right" richColors closeButton />
          </BrowserRouter>
        </OfflineSyncProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
