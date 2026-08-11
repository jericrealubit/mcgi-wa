import "server-only"

import { redirect } from "next/navigation"
import type { SupabaseClient, User } from "@supabase/supabase-js"

import { roleAtLeast } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { AppRole, ProfileRow } from "@/lib/types/database"

/**
 * Server-side session and role helpers.
 *
 * Everything here goes through the anon-key client in lib/supabase/server.ts,
 * so every read is still filtered by RLS. The service-role client
 * (lib/supabase/admin.ts) is reserved for the two anonymous registration
 * routes — see PLAN.md §8.3.
 */

/** The slice of the profile the admin shell needs on every request. */
export type SessionProfile = Pick<
  ProfileRow,
  | "id"
  | "first_name"
  | "last_name"
  | "role"
  | "group_id"
  | "email"
  // Needed by the member shell, which shows an "awaiting approval" panel rather
  // than a dashboard to anyone who is not yet an active member (0003).
  | "status"
  | "public_digital_id"
>

export type SessionContext = {
  /** The auth.users row — `user.id` is NOT `profile.id`. */
  user: User
  profile: SessionProfile
}

const PROFILE_COLUMNS =
  "id, first_name, last_name, role, group_id, email, status, public_digital_id"

async function readOwnProfile(
  supabase: SupabaseClient,
  authUserId: string
): Promise<SessionProfile | null> {
  // RLS policy "member reads own profile" (auth_user_id = auth.uid()) makes
  // this readable by every signed-in user, whatever their role.
  const { data } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("auth_user_id", authUserId)
    .maybeSingle<SessionProfile>()

  return data ?? null
}

/**
 * The signed-in user plus their member profile, or null.
 *
 * Null covers both "not signed in" and "signed in but no linked profile" —
 * the second happens when someone authenticates with an email that
 * link_auth_user() could not match to a member record.
 */
export async function getSessionProfile(): Promise<SessionContext | null> {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return null

  const profile = await readOwnProfile(supabase, user.id)
  if (!profile) return null

  return { user, profile }
}

/**
 * Gate a server-rendered tree at `min`, redirecting rather than returning.
 *
 * The two redirect targets are deliberately different:
 *   - no session at all  → /login, where signing in fixes it
 *   - session, no rank   → /no-access, because bouncing a signed-in user to a
 *                          sign-in form they have already completed just loops
 *
 * /no-access lives OUTSIDE /admin on purpose: Task 3 puts requireStaff() in the
 * /admin layout, so a no-access page nested under /admin would gate itself and
 * redirect forever.
 */
export async function requireRole(min: AppRole): Promise<SessionContext> {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect("/login")

  const profile = await readOwnProfile(supabase, user.id)

  // A missing profile is an authenticated stranger, not an anonymous visitor,
  // so it lands on /no-access alongside the under-ranked.
  if (!profile || !roleAtLeast(profile.role, min)) redirect("/no-access")

  return { user, profile }
}

/** Any staff role — group_servant and up. The /admin gate. */
export async function requireStaff(): Promise<SessionContext> {
  return requireRole("group_servant")
}

/**
 * Is `value` safe to hand to a redirect?
 *
 * Only same-origin absolute paths. `//evil.com` is protocol-relative and
 * `/\evil.com` is normalised to the same thing by browsers, so both are
 * rejected — an unvalidated `next` on a sign-in endpoint is an open redirect.
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value) return null
  if (!value.startsWith("/")) return null
  if (value.startsWith("//") || value.startsWith("/\\")) return null
  return value
}
