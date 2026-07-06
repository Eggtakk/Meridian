import { createClient } from "@supabase/supabase-js";

// Cloud sync backend. These come from the environment (see .env.example) —
// without them the app still runs, but sign-in/sign-up and cross-device sync
// are disabled and the app silently falls back to this-device-only storage.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

if (!supabaseConfigured) {
  // eslint-disable-next-line no-console
  console.warn(
    "[Meridian] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set — cloud sync is disabled."
  );
}

export const supabase = createClient(url || "https://placeholder.supabase.co", anonKey || "placeholder");
