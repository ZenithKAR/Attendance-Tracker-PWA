import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const DEMO_MODE_RAW = import.meta.env.VITE_DEMO_MODE as string | undefined;

export const isDemoMode = String(DEMO_MODE_RAW ?? "").toLowerCase() === "true";

export const isSupabaseConfigured = Boolean(
  !isDemoMode && SUPABASE_URL && SUPABASE_ANON_KEY,
);

let client: SupabaseClient | null = null;

/**
 * Returns the configured Supabase client, or `null` in demo mode or when
 * credentials are absent. Sessions are persisted in localStorage so offline
 * startup can read `getSession()` without making a network request.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return null;
  }
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

export function getSupabaseConfig(): { url: string; anonKey: string } | null {
  if (!isSupabaseConfigured || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return null;
  }
  return { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
}
