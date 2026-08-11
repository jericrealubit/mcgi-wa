import type { SupabaseClient } from "@supabase/supabase-js"

import type { EventRow } from "@/lib/types/database"

/** The columns the public pages render. */
export type PublicEvent = Pick<
  EventRow,
  | "id"
  | "name"
  | "description"
  | "event_date"
  | "location"
  | "registration_fee"
  | "registration_slug"
>

const PUBLIC_EVENT_COLUMNS =
  "id, name, description, event_date, location, registration_fee, registration_slug"

/**
 * Every event the public may see, soonest first.
 *
 * The `status = 'open'` filter is deliberate and load-bearing, not belt-and-
 * braces. The RLS policy is `using (status = 'open' or public.is_staff())`, so
 * dropping the filter would keep anonymous visitors correct while quietly
 * leaking every draft event to any signed-in staff member browsing the public
 * site. Filtering here means the page renders identically for everyone.
 *
 * Lives in one place so the home page and /events cannot drift apart on it.
 *
 * Undated events sort last: a date "to be confirmed" is not more urgent than a
 * date that is set, which is what nullsFirst would imply.
 */
export async function getOpenEvents(supabase: SupabaseClient) {
  return supabase
    .from("events")
    .select(PUBLIC_EVENT_COLUMNS)
    .eq("status", "open")
    .order("event_date", { ascending: true, nullsFirst: false })
    .returns<PublicEvent[]>()
}
