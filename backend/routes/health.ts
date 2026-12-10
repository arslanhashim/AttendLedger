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

  if (status.ready) {
    try {
      const supabase = getSupabaseAdmin();
      const { error } = await supabase.from('profiles').select('id').limit(1);
      if (!error) {
        schemaReady = true;
      } else {
        dbError = error.message;
      }
    } catch (err) {
      dbError = err instanceof Error ? err.message : 'Database connection check failed';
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
    const seedPath = path.resolve(baseDir, 'seed.sql');

    const migrationSql = fs.existsSync(migrationPath)
      ? fs.readFileSync(migrationPath, 'utf-8')
      : '';
    const grantsFixSql = fs.existsSync(grantsFixPath)
      ? fs.readFileSync(grantsFixPath, 'utf-8')
      : '';
    const seedSql = fs.existsSync(seedPath) ? fs.readFileSync(seedPath, 'utf-8') : '';

    res.json({ migrationSql, grantsFixSql, seedSql });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load SQL scripts' });
  }
});

export default router;
