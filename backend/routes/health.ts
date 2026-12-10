import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { env, getConfigStatus } from '../config/env.ts';
import { getSupabaseAdmin } from '../config/supabase.ts';

const router = Router();

function decodeJwtRole(token: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8')) as {
      role?: string;
    };
    return payload.role || null;
  } catch {
    return null;
  }
}

function formatHealthError(err: unknown): string {
  if (!err || typeof err !== 'object') {
    return typeof err === 'string' ? err : 'Database connection check failed';
  }
  const record = err as {
    message?: string;
    details?: string;
    cause?: { code?: string; message?: string; errno?: string | number };
  };
  const parts: string[] = [];
  if (record.message) parts.push(record.message);
  if (record.details && !parts.includes(record.details)) {
    const cleanDetails = record.details.replace(/\s+/g, ' ').trim();
    if (cleanDetails && cleanDetails !== record.message) {
      parts.push(cleanDetails);
    }
  }
  if (record.cause) {
    const causeParts = [record.cause.code, record.cause.message].filter(Boolean);
    if (causeParts.length > 0) {
      parts.push(`Cause: ${causeParts.join(' - ')}`);
    }
  }
  return parts.join(' | ') || 'Database connection check failed';
}

router.get('/', (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

router.get('/config', async (_req, res) => {
  const status = getConfigStatus();
  const serviceRoleKeyRole = status.serviceRoleConfigured
    ? decodeJwtRole(env.supabaseServiceRoleKey)
    : null;
  const serviceRoleValid = serviceRoleKeyRole === 'service_role';

  let schemaReady = false;
  let dbError: string | null = null;

  if (status.supabaseUrlConfigured && !status.supabaseUrlValid) {
    dbError = 'Invalid SUPABASE_URL format. It must start with https:// (for example https://your-project.supabase.co).';
  } else if (status.ready) {
    try {
      const supabase = getSupabaseAdmin();
      const { error } = await supabase.from('profiles').select('id').limit(1);
      if (!error) {
        schemaReady = true;
      } else {
        dbError = formatHealthError(error);
      }
    } catch (err) {
      dbError = formatHealthError(err);
    }
  }

  res.json({
    ...status,
    serviceRoleValid,
    schemaReady,
    dbError,
  });
});

router.get('/sql-scripts', (_req, res) => {
  try {
    const baseDir = path.resolve(process.cwd(), 'supabase');
    const migrationPath = path.resolve(baseDir, 'migrations', '001_initial_schema.sql');
    const grantsFixPath = path.resolve(baseDir, 'migrations', '002_grants_and_rls_fixes.sql');
    const optionalEmailPath = path.resolve(baseDir, 'migrations', '003_optional_invitation_email.sql');
    const seedPath = path.resolve(baseDir, 'seed.sql');

    const migrationSql = fs.existsSync(migrationPath)
      ? fs.readFileSync(migrationPath, 'utf-8')
      : '';
    const grantsFixSql = fs.existsSync(grantsFixPath)
      ? fs.readFileSync(grantsFixPath, 'utf-8')
      : '';
    const optionalEmailSql = fs.existsSync(optionalEmailPath)
      ? fs.readFileSync(optionalEmailPath, 'utf-8')
      : '';
    const seedSql = fs.existsSync(seedPath) ? fs.readFileSync(seedPath, 'utf-8') : '';

    res.json({ migrationSql, grantsFixSql, optionalEmailSql, seedSql });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load SQL scripts' });
  }
});

export default router;
