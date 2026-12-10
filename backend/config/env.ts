import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
};

export function getConfigStatus() {
  const supabaseUrlConfigured = Boolean(env.supabaseUrl && !env.supabaseUrl.includes('MY_'));
  const supabaseAnonKeyConfigured = Boolean(env.supabaseAnonKey && !env.supabaseAnonKey.includes('MY_'));
  const serviceRoleConfigured = Boolean(
    env.supabaseServiceRoleKey && !env.supabaseServiceRoleKey.includes('MY_')
  );

  return {
    supabaseUrlConfigured,
    supabaseAnonKeyConfigured,
    serviceRoleConfigured,
    ready: supabaseUrlConfigured && supabaseAnonKeyConfigured && serviceRoleConfigured,
  };
}
