import { NextResponse, type NextRequest } from "next/server"

import { safeNextPath } from "@/lib/auth"
import { isStaff } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { ProfileRow } from "@/lib/types/database"

/**
 * Magic-link landing point: exchange the one-time code for a session, then
 * bind the auth.users row to the member profile it belongs to.
 *
 * Failure always lands on /auth/auth-error with a short reason code. The raw
 * Supabase error is never forwarded — on a sign-in endpoint it would leak
 * whether an account exists and what state it is in.
 */

function errorRedirect(request: NextRequest, reason: string) {
  const url = new URL("/auth/auth-error", request.nextUrl.origin)
  url.searchParams.set("reason", reason)
  return NextResponse.redirect(url)
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")
  const next = safeNextPath(request.nextUrl.searchParams.get("next"))

  if (!code) return errorRedirect(request, "missing_code")

  const supabase = await createClient()

  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(
    code
  )

  if (exchangeError) return errorRedirect(request, "exchange_failed")

  // SECURITY DEFINER, takes no arguments, reads the email from the verified
  // JWT, and is idempotent — safe to call on every sign-in. Returns the
  // profile id, or null when no member record matches.
  const { data: profileId, error: linkError } =
    await supabase.rpc("link_auth_user")

  if (linkError) return errorRedirect(request, "link_failed")
  if (!profileId) return errorRedirect(request, "no_profile")

  // Where "home" is depends on who they are. Sending everyone to /admin was
  // fine while only staff had accounts; now a member signing in would be
  // bounced by requireStaff() to /no-access, having done nothing wrong.
  //
  // Read through the anon-key client, so RLS ("member reads own profile")
  // applies — this returns the caller's own role or nothing.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", profileId)
    .maybeSingle<Pick<ProfileRow, "role">>()

  const home = isStaff(profile?.role) ? "/admin" : "/dashboard"

  return NextResponse.redirect(
    new URL(next ?? home, request.nextUrl.origin)
  )
}
