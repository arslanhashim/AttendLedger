import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Database, Download, RefreshCw, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import type { SupabaseConfigStatus } from '../types';

interface Props {
  configStatus: SupabaseConfigStatus | null;
  clientConfigured: boolean;
  onRetry: () => Promise<void>;
}

export function SetupRequiredView({ configStatus, clientConfigured, onRetry }: Props) {
  const [scripts, setScripts] = useState<{
    migrationSql: string;
    grantsFixSql: string;
    seedSql: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    fetch('/api/health/sql-scripts')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setScripts(data);
      })
      .catch(() => {});
  }, []);

  const handleCopySql = async (sql: string, label: string) => {
    try {
      await navigator.clipboard.writeText(sql);
      toast.success(`${label} copied to clipboard.`);
    } catch {
      toast.error('Clipboard access unavailable. Use Download instead.');
    }
  };

  const handleDownloadSql = (sql: string, filename: string) => {
    const blob = new Blob([sql], { type: 'text/sql' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCheck = async () => {
    setChecking(true);
    await onRetry();
    setChecking(false);
  };

  const items = [
    {
      label: 'Frontend Supabase URL & Anon Key (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)',
      ok: clientConfigured,
    },
    {
      label: 'Server Supabase URL & Anon Key (SUPABASE_URL, SUPABASE_ANON_KEY)',
      ok: Boolean(configStatus?.supabaseUrlConfigured && configStatus?.supabaseAnonKeyConfigured),
    },
    {
      label: 'Server Service Role Key (SUPABASE_SERVICE_ROLE_KEY)',
      ok: Boolean(configStatus?.serviceRoleConfigured && configStatus?.serviceRoleValid !== false),
      warnText:
        configStatus?.serviceRoleConfigured && configStatus?.serviceRoleValid === false
          ? 'Wrong key type (anon key used instead of service_role)'
          : undefined,
    },
    {
      label: 'PostgreSQL Schema, Grants & RLS Ready (profiles table accessible)',
      ok: Boolean(configStatus?.schemaReady),
    },
  ];

  const isPermissionDenied = Boolean(
    configStatus?.dbError?.toLowerCase().includes('permission denied')
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="w-full max-w-3xl space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-medium text-primary">AttendLedger · University Attendance System</p>
          <h1 className="text-2xl font-bold tracking-tight">
            Complete Supabase Database Setup
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            This application uses real Supabase PostgreSQL storage, Row Level Security, and Supabase Authentication. Verify the checklist items below to launch the dashboard.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="h-4 w-4 text-primary" />
              Configuration Checklist
            </CardTitle>
            <CardDescription>
              Environment variables come from AI Studio Secrets or <code className="font-mono text-xs">.env</code>, and SQL migrations run in your Supabase SQL Editor.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {items.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between rounded-md border border-border px-4 py-3 text-sm gap-4"
              >
                <span className="font-medium">{item.label}</span>
                {item.ok ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                    <CheckCircle2 className="h-4 w-4" />
                    Configured
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 shrink-0">
                    <ShieldAlert className="h-4 w-4" />
                    {item.warnText || 'Action Needed'}
                  </span>
                )}
              </div>
            ))}

            {configStatus?.dbError && configStatus.ready && !configStatus.schemaReady && (
              <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <p className="font-semibold">Database diagnostic: {configStatus.dbError}</p>
                {isPermissionDenied && (
                  <p>
                    Your tables exist, but Supabase API roles (<code className="font-mono">service_role</code> / <code className="font-mono">authenticated</code>) are missing SQL <code className="font-mono">GRANT</code> permissions on <code className="font-mono">public</code>. Copy and run <code className="font-mono">002_grants_and_rls_fixes.sql</code> in your Supabase SQL Editor, then click Re-check Connection.
                  </p>
                )}
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Button onClick={handleCheck} disabled={checking}>
                <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
                Re-check Connection
              </Button>
              {scripts?.grantsFixSql && isPermissionDenied && (
                <Button
                  variant="default"
                  onClick={() => handleCopySql(scripts.grantsFixSql, 'Grants & RLS Fix SQL')}
                >
                  <Copy className="h-4 w-4" />
                  Copy 002_grants_and_rls_fixes.sql
                </Button>
              )}
              {scripts?.migrationSql && (
                <>
                  <Button
                    variant="outline"
                    onClick={() => handleCopySql(scripts.migrationSql, 'Full Migration SQL')}
                  >
                    <Copy className="h-4 w-4" />
                    Copy 001_initial_schema.sql
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() =>
                      handleDownloadSql(scripts.migrationSql, '001_initial_schema.sql')
                    }
                  >
                    <Download className="h-4 w-4" />
                    Download Migration SQL
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
