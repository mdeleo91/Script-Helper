import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

/**
 * True only when both Supabase env vars are present. When false the app runs
 * in local-only mode: no login screen, board persists to localStorage.
 */
export const isSupabaseConfigured = Boolean(url && anonKey);

/**
 * The shared Supabase client, or null when the app is unconfigured. Guard every
 * use with `isSupabaseConfigured` (or a null check) so local-only mode never
 * touches the network.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url!, anonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
