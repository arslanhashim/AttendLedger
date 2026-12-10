import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function cleanClientEnv(value: string | undefined, stripSlash = false): string {
  let cleaned = (value || '').trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return stripSlash ? cleaned.replace(/\/+$/, '') : cleaned;
}

const supabaseUrl = cleanClientEnv(import.meta.env.VITE_SUPABASE_URL as string | undefined, true);
const supabaseAnonKey = cleanClientEnv(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

export const isClientSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    (supabaseUrl.startsWith('https://') || supabaseUrl.startsWith('http://')) &&
    !supabaseUrl.includes('MY_') &&
    !supabaseAnonKey.includes('MY_')
);

export const supabase: SupabaseClient | null = isClientSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
