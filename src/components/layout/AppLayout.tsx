import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  GraduationCap,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  User,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useOfflineSync } from '../../hooks/useOfflineSync';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/utils';
import type { NotificationItem } from '../../types';
import { Button } from '../ui/button';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { profile, isMonitor, signOut, theme, toggleTheme } = useAuth();
  const { isOnline, pendingCount, isSyncing, syncAllPending } = useOfflineSync();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const { data: notifData } = useQuery({
    queryKey: ['notifications', profile?.id],
    queryFn: () => apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
    enabled: Boolean(profile && isOnline),
    refetchInterval: 45000,
  });

  const unreadCount = (notifData?.notifications || []).filter((n) => !n.is_read).length;

  const teacherNav: NavItem[] = [
    { label: 'Dashboard', to: '/teacher', icon: LayoutDashboard, end: true },
    { label: 'My Classes', to: '/teacher/classes', icon: BookOpen },
    { label: 'Students', to: '/teacher/students', icon: Users },
    { label: 'Mark Attendance', to: '/teacher/attendance', icon: CalendarCheck },
    { label: 'Attendance History', to: '/teacher/history', icon: History },
    { label: 'Class Monitors', to: '/teacher/monitors', icon: ShieldCheck },
    { label: 'Reports & Exports', to: '/teacher/reports', icon: FileSpreadsheet },
    { label: 'Notifications', to: '/teacher/notifications', icon: Bell },
    { label: 'Settings', to: '/teacher/settings', icon: Settings },
  ];

  const studentNav: NavItem[] = [
    { label: 'Dashboard', to: '/student', icon: LayoutDashboard, end: true },
    { label: 'My Classes', to: '/student/classes', icon: BookOpen },
    { label: 'My Attendance', to: '/student/attendance', icon: ClipboardCheck },
    { label: 'Attendance History', to: '/student/history', icon: History },
    { label: 'Notifications', to: '/student/notifications', icon: Bell },
    { label: 'Profile', to: '/student/profile', icon: User },
    { label: 'Settings', to: '/student/settings', icon: Settings },
  ];

  const monitorNav: NavItem[] = [
    { label: 'My Monitor Responsibilities', to: '/student/monitor', icon: ShieldCheck, end: true },
    { label: 'Mark Class Attendance', to: '/student/monitor/mark', icon: CalendarCheck },
    { label: 'Delegation Status', to: '/student/monitor/delegations', icon: Clock },
  ];

  const primaryNav = profile?.role === 'teacher' ? teacherNav : studentNav;
  const allNav = profile?.role === 'student' && isMonitor ? [...primaryNav, ...monitorNav] : primaryNav;
  const activeItem =
    allNav.find((item) =>
      item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
    ) || primaryNav[0];

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-border px-5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <GraduationCap className="h-4 w-4" />
          </div>
          <span className="font-semibold tracking-tight text-foreground truncate">
            AttendLedger
          </span>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded-md p-1.5 text-muted-foreground hover:bg-secondary cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <nav className="space-y-1">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                  )
                }
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.label === 'Notifications' && unreadCount > 0 && (
                  <span className="font-mono text-xs tabular-nums text-primary font-semibold">
                    {unreadCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {profile?.role === 'student' && isMonitor && (
          <div className="space-y-1 pt-4 border-t border-border">
            <p className="px-3 pb-1 text-xs font-semibold text-muted-foreground">
              Class Monitor
            </p>
            {monitorNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        )}
      </div>

      <div className="border-t border-border p-4 space-y-3">
        <div className="space-y-0.5 min-w-0">
          <p className="text-sm font-medium text-foreground truncate">{profile?.full_name}</p>
          <p className="text-xs text-muted-foreground truncate">
            {profile?.role === 'teacher' ? 'Faculty' : 'Student'}
            {isMonitor ? ' · Monitor' : ''}
            {profile?.roll_number ? ` · ${profile.roll_number}` : ''}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="w-full justify-start"
          onClick={handleLogout}
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-border bg-card">
        <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-card border-r border-border h-full">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 border-b border-border bg-card/95 backdrop-blur-xs px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-md p-2 text-muted-foreground hover:bg-secondary cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-muted-foreground">
                {profile?.role === 'teacher' ? 'Teacher' : 'Student'}
              </span>
              <span className="hidden sm:inline text-muted-foreground">/</span>
              <span className="font-semibold text-foreground truncate">
                {activeItem?.label || 'Dashboard'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Real Offline/Online & Pending Sync Indicator */}
            <div className="flex items-center gap-2 text-xs">
              {isOnline ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                  <Wifi className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Online</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium whitespace-nowrap">
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>Offline</span>
                </span>
              )}

              {pendingCount > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => syncAllPending(false)}
                  disabled={!isOnline || isSyncing}
                  className="h-8 text-xs tabular-nums"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  Sync ({pendingCount})
                </Button>
              )}
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="h-9 w-9"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={() =>
                navigate(
                  profile?.role === 'teacher' ? '/teacher/notifications' : '/student/notifications'
                )
              }
              aria-label="Notifications"
              className="relative h-9 w-9"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-primary" />
              )}
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
