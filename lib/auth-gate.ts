import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { isStaff } from "@/lib/roles"
import type { AppRole, ProfileStatus } from "@/lib/types/database"

/**
 * The one place membership is decided after a session exists.
 *
 * Both sign-in paths converge here: the OAuth callback (after
 * exchangeCodeForSession) and the OTP path (after verifyOtp). Keeping it in a
 * single function means Google and the 6-digit code can never drift into
 * different gating rules.
 *
 * Google — and email OTP with shouldCreateUser:true — only prove the person
 * controls that address. They do NOT prove membership. link_auth_user() binds
 * the auth user to a member profile IF one exists for the verified email; when
 * none does, this returns `no_member` and the caller signs the session out.
 */

type GateResult =
  | { kind: "member"; home: string }
  | { kind: "no_member" }
  | { kind: "error" }

type GateProfile = { role: AppRole; status: ProfileStatus }

export async function resolveSignedInMember(
  supabase: SupabaseClient
): Promise<GateResult> {
  // SECURITY DEFINER, reads the email from the verified JWT, idempotent.
  // Returns the profile id, or null when no member record matches the email.
  const { data: profileId, error: linkError } =
    await supabase.rpc("link_auth_user")

  if (linkError) return { kind: "error" }
  if (!profileId) return { kind: "no_member" }

  // Read through the anon-key client so RLS ("member reads own profile")
  // applies — this returns the caller's own row or nothing.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, status")
    .eq("id", profileId)
    .maybeSingle<GateProfile>()

  if (!profile) return { kind: "no_member" }

  // A pending or rejected applicant is still a member record — send them to
  // /dashboard, which shows the "awaiting approval" panel (0003) rather than a
  // dashboard. Only the total absence of a profile is "not a member".
  const home = isStaff(profile.role) ? "/admin" : "/dashboard"
  return { kind: "member", home }
}
