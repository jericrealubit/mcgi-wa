import { NextResponse, type NextRequest } from "next/server"

import { resolveSignedInMember } from "@/lib/auth-gate"
import { safeNextPath } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

/**
 * Membership gate for the OTP path.
 *
 * verifyOtp already set the session, so unlike /auth/callback there is no code
 * to exchange here — this route exists only to run the SAME gate the OAuth
 * callback runs, so a code sign-in and a Google sign-in reach the member check
 * through one function (lib/auth-gate.ts).
 *
 * A non-member who somehow obtained a code (they cannot, without the email) is
 * signed out and sent to /auth/no-member, exactly as in the callback.
 */

export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get("next"))
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    // No session — the verify never completed. Back to the start.
    return NextResponse.redirect(new URL("/login", request.nextUrl.origin))
  }

  const gate = await resolveSignedInMember(supabase)

  if (gate.kind === "error") {
    const url = new URL("/auth/auth-error", request.nextUrl.origin)
    url.searchParams.set("reason", "link_failed")
    return NextResponse.redirect(url)
  }

  if (gate.kind === "no_member") {
    const email = user.email ?? ""
    await supabase.auth.signOut()
    const url = new URL("/auth/no-member", request.nextUrl.origin)
    if (email) url.searchParams.set("email", email)
    return NextResponse.redirect(url)
  }

  return NextResponse.redirect(
    new URL(next ?? gate.home, request.nextUrl.origin)
  )
}
