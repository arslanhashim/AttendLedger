import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, getConfigStatus } from './env.ts';

let adminClient: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  const status = getConfigStatus();
  if (!status.ready) {
    throw new Error(
      'Supabase server configuration is incomplete. Set SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.'
    );
  }

  if (!adminClient) {
    adminClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return adminClient;
}

export function createUserSupabaseClient(accessToken: string): SupabaseClient {
  const status = getConfigStatus();
  if (!status.supabaseUrlConfigured || !status.supabaseAnonKeyConfigured) {
    throw new Error('Supabase client configuration is incomplete.');
  }

  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
