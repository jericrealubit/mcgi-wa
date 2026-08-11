import { NextResponse } from "next/server"
import { z } from "zod"

import {
  checkRateLimit,
  clientIp,
  hashIp,
  recordLookupAttempt,
  verifyTurnstile,
} from "@/lib/security"
import { createAdminClient } from "@/lib/supabase/admin"
import type { ProfileStatus } from "@/lib/types/database"

/**
 * Does this email belong to a member, and can they sign in yet?
 *
 * Called by /login before requesting a magic link, so the form can say "we
 * couldn't find that email" and point at /signup instead of sending a link
 * nobody can use. Without it a typo produced a silent success, and a
 * non-member got an email that dead-ends at /auth/auth-error.
 *
 * SECURITY TRADE-OFF, deliberate and worth knowing: this endpoint confirms
 * whether an address is on the membership roll, which /api/lookup and
 * /api/signup both go out of their way NOT to do. Church membership is
 * sensitive information, so the same two guards those routes use are
 * mandatory here rather than optional — Turnstile first, then the shared
 * sliding-window rate limit, so the roll cannot be walked by a script.
 *
 * `rejected` is reported as not_found on purpose. Telling an unauthenticated
 * caller that an application was turned down leaks a decision about a person
 * to anyone who can guess their address, and it is news that should come from
 * a group servant rather than a login form.
 */

export const runtime = "nodejs"

const bodySchema = z.object({
  email: z.email().trim().max(255),
  turnstileToken: z.string().optional(),
})

/**
 * Not exported: Next type-checks the export surface of a route module, and the
 * client needs the shape rather than this symbol. The matching union lives in
 * components/auth/login-form.tsx — keep them in step.
 */
type CheckEmailStatus = "active" | "pending" | "not_found"

/**
 * Escape a literal for use as a PostgREST `ilike` pattern.
 *
 * Matching has to be case-insensitive — `profiles.email` is stored as typed,
 * and the unique index is on `lower(email)` — but PostgREST cannot express
 * `lower(col) = lower($1)`. `ilike` with every wildcard escaped is exactly
 * case-insensitive equality. `*` is included because PostgREST rewrites it to
 * `%` before Postgres sees the pattern.
 */
function likeLiteral(value: string) {
  return value.replace(/[\\%_*]/g, (char) => `\\${char}`)
}

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))

  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 })
  }

  const { email, turnstileToken } = parsed.data
  const ip = clientIp(request.headers)
  const ipHash = hashIp(ip)

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return NextResponse.json({ error: "verification_failed" }, { status: 403 })
  }

  if (!(await checkRateLimit(ipHash))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 })
  }

  // Service role on purpose: `anon` has no read on profiles, and this runs
  // before anyone is signed in, so there is no session for RLS to scope.
  const { data, error } = await createAdminClient()
    .from("profiles")
    .select("status")
    .ilike("email", likeLiteral(email))
    .maybeSingle<{ status: ProfileStatus }>()

  if (error) {
    // Never forward the Postgres message — it names columns and constraints,
    // and this response goes to an unauthenticated browser.
    return NextResponse.json({ error: "lookup_failed" }, { status: 500 })
  }

  // Shares the sliding window with /api/lookup and /api/signup: someone
  // probing one anonymous member-table endpoint must not get a fresh budget
  // by switching to another.
  await recordLookupAttempt(ipHash, email, data !== null)

  const status: CheckEmailStatus =
    data?.status === "active"
      ? "active"
      : data?.status === "pending"
        ? "pending"
        : "not_found"

  return NextResponse.json({ status })
}
