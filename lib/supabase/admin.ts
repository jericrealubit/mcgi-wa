import "server-only"

import { createClient as createSupabaseClient } from "@supabase/supabase-js"

import { publicEnv, serverEnv } from "@/lib/env"

/**
 * Service-role client. Bypasses RLS entirely.
 *
 * Only for the two anonymous registration route handlers and for writing
 * lookup_attempts. Never import this into a Client Component — the
 * "server-only" import above turns that mistake into a build error.
 */
export function createAdminClient() {
  return createSupabaseClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    serverEnv().SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
    }
  )
}
