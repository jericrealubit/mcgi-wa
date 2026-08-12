import { NextResponse, type NextRequest } from "next/server"

import { resolveSignedInMember } from "@/lib/auth-gate"
import { safeNextPath } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

/**
 * OAuth / PKCE landing point: exchange the one-time code for a session, then
 * run the shared membership gate.
 *
 * A signed-in non-member (any Google account not on a member record) is signed
 * back out and sent to /auth/no-member — Google proves the address, not
 * membership. The gate lives in lib/auth-gate.ts so this route and the OTP
 * path apply identical rules.
 *
 * Failure lands on /auth/auth-error with a short reason. The raw Supabase error
 * is never forwarded.
 */

function redirectTo(request: NextRequest, path: string): NextResponse {
  return NextResponse.redirect(new URL(path, request.nextUrl.origin))
}

function errorRedirect(request: NextRequest, reason: string): NextResponse {
  const url = new URL("/auth/auth-error", request.nextUrl.origin)
  url.searchParams.set("reason", reason)
  return NextResponse.redirect(url)
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")
  const next = safeNextPath(request.nextUrl.searchParams.get("next"))

  if (!code) return errorRedirect(request, "missing_code")

  const supabase = await createClient()

  const { error: exchangeError } =
    await supabase.auth.exchangeCodeForSession(code)
  if (exchangeError) return errorRedirect(request, "exchange_failed")

  const gate = await resolveSignedInMember(supabase)

  if (gate.kind === "error") return errorRedirect(request, "link_failed")

  if (gate.kind === "no_member") {
    // Read the address before signing out, so the no-member page can name it.
    const {
      data: { user },
    } = await supabase.auth.getUser()
    const email = user?.email ?? ""

    await supabase.auth.signOut()

    const url = new URL("/auth/no-member", request.nextUrl.origin)
    if (email) url.searchParams.set("email", email)
    return NextResponse.redirect(url)
  }

  return redirectTo(request, next ?? gate.home)
}
