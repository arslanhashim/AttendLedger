import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Database, Download, RefreshCw, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { BrandLogo } from './BrandLogo';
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
      ok: Boolean(
        configStatus?.supabaseUrlConfigured &&
          configStatus?.supabaseUrlValid !== false &&
          configStatus?.supabaseAnonKeyConfigured
      ),
      warnText:
        configStatus?.supabaseUrlConfigured && configStatus?.supabaseUrlValid === false
          ? 'Invalid URL format (must start with https://)'
          : undefined,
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

  const dbErrorLower = (configStatus?.dbError || '').toLowerCase();
  const isPermissionDenied = dbErrorLower.includes('permission denied');
  const isNetworkFailure =
    dbErrorLower.includes('fetch failed') ||
    dbErrorLower.includes('enotfound') ||
    dbErrorLower.includes('etimedout') ||
    dbErrorLower.includes('econnrefused') ||
    dbErrorLower.includes('err_address_invalid') ||
    dbErrorLower.includes('certificate') ||
    dbErrorLower.includes('network');

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="w-full max-w-3xl space-y-6">
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <span className="text-xs font-medium text-primary">AttendLedger</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            Complete Supabase Database Setup
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Verify the configuration items below to launch your classroom attendance dashboard.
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

            {configStatus?.dbError && !configStatus.schemaReady && (
              <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <p className="font-semibold">Database diagnostic: {configStatus.dbError}</p>
                {configStatus.supabaseHost && (
                  <p className="font-mono text-[11px] opacity-90">
                    Target Supabase host: {configStatus.supabaseHost}
                  </p>
                )}
                {isPermissionDenied && (
                  <p>
                    Your tables exist, but Supabase API roles (<code className="font-mono">service_role</code> / <code className="font-mono">authenticated</code>) are missing SQL <code className="font-mono">GRANT</code> permissions on <code className="font-mono">public</code>. Copy and run <code className="font-mono">002_grants_and_rls_fixes.sql</code> in your Supabase SQL Editor, then click Re-check Connection.
                  </p>
                )}
                {isNetworkFailure && (
                  <div className="space-y-1 pt-0.5">
                    <p className="font-medium">
                      Your local Node server could not reach Supabase over HTTPS:
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      <li>
                        Verify <code className="font-mono">SUPABASE_URL</code> and <code className="font-mono">VITE_SUPABASE_URL</code> in <code className="font-mono">.env</code> match <code className="font-mono">https://&lt;project-ref&gt;.supabase.co</code> with no typos or extra characters.
                      </li>
                      <li>
                        If your network/ISP has DNS or IPv6 issues (such as <code className="font-mono">ENOTFOUND</code> or <code className="font-mono">ERR_ADDRESS_INVALID</code>), set your DNS to <code className="font-mono">1.1.1.1</code> or <code className="font-mono">8.8.8.8</code>, or disconnect any blocking VPN/proxy.
                      </li>
                      <li>
                        Check that your Supabase project is active (not paused) in the Supabase Dashboard, then restart <code className="font-mono">npm run dev</code> after updating <code className="font-mono">.env</code>.
                      </li>
                    </ul>
                  </div>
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
