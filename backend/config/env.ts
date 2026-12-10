import dotenv from 'dotenv';

dotenv.config();

function cleanEnv(value: string | undefined, stripTrailingSlash = false): string {
  let cleaned = (value || '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (stripTrailingSlash) {
    cleaned = cleaned.replace(/\/+$/, '');
  }
  return cleaned;
}

function parseSupabaseHost(url: string): { valid: boolean; host: string | null } {
  if (!url) return { valid: false, host: null };
  try {
    const parsed = new URL(url);
    const valid =
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      Boolean(parsed.hostname) &&
      !url.includes('MY_');
    return { valid, host: parsed.hostname || null };
  } catch {
    return { valid: false, host: null };
  }
}

export const env = {
  port: Number(cleanEnv(process.env.PORT) || 3000),
  nodeEnv: cleanEnv(process.env.NODE_ENV) || 'development',
  appUrl: cleanEnv(process.env.APP_URL, true) || 'http://localhost:3000',
  allowedOrigins: cleanEnv(process.env.ALLOWED_ORIGINS)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  supabaseUrl: cleanEnv(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, true),
  supabaseAnonKey: cleanEnv(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY),
  supabaseServiceRoleKey: cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY),
};

export function getConfigStatus() {
  const supabaseUrlConfigured = Boolean(env.supabaseUrl && !env.supabaseUrl.includes('MY_'));
  const { valid: supabaseUrlValid, host: supabaseHost } = parseSupabaseHost(env.supabaseUrl);
  const supabaseAnonKeyConfigured = Boolean(env.supabaseAnonKey && !env.supabaseAnonKey.includes('MY_'));
  const serviceRoleConfigured = Boolean(
    env.supabaseServiceRoleKey && !env.supabaseServiceRoleKey.includes('MY_')
  );

  return {
    supabaseUrlConfigured,
    supabaseUrlValid,
    supabaseHost,
    supabaseAnonKeyConfigured,
    serviceRoleConfigured,
    ready:
      supabaseUrlConfigured &&
      supabaseUrlValid &&
      supabaseAnonKeyConfigured &&
      serviceRoleConfigured,
  };
}
