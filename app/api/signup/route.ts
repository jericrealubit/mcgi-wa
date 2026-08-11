import { NextResponse } from "next/server"
import { z } from "zod"

import { normalizeMobile } from "@/lib/mobile"
import {
  checkRateLimit,
  clientIp,
  hashIp,
  recordLookupAttempt,
  verifyTurnstile,
} from "@/lib/security"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Membership applications from /signup.
 *
 * Same shape as /api/register: Node runtime because it holds the service-role
 * key, Turnstile first, then the rate limit, then a SECURITY DEFINER RPC. The
 * ordering matters — Turnstile is the cheap filter that keeps scripted traffic
 * from consuming the rate-limit budget of real people behind the same NAT.
 *
 * The rate limit matters MORE here than on /api/lookup, because this endpoint
 * writes rows. submit_member_signup() is granted to service_role only, so this
 * route is the only way to reach it and neither check can be skipped.
 *
 * Every outcome an applicant can cause returns the same 200 `{ ok: true }` —
 * including a duplicate email or mobile, which the RPC swallows. email and
 * mobile_normalized are both UNIQUE, so a distinguishable response would let
 * anyone test an address against the membership roll. Same reasoning as the
 * uniform 404 on /api/lookup (PLAN.md §7).
 */

export const runtime = "nodejs"

/** Optional free text: trimmed, capped, empty string becomes undefined. */
function optionalText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length === 0 ? undefined : value))
    .optional()
}

const bodySchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  // Required: it is how staff reach an applicant, and after approval it is one
  // of the two identifiers the event registration flow matches on.
  mobile: z
    .string()
    .trim()
    .max(40)
    .refine(
      (value) => normalizeMobile(value) !== null,
      "Enter a mobile number with at least 9 digits."
    ),
  // Required: link_auth_user() matches a profile to an auth user by email, so
  // an applicant with none could never sign in once approved.
  email: z.email().trim().max(255),
  homeAddress: optionalText(500),
  churchId: optionalText(64),
  locale: optionalText(16),
  // `date` in Postgres — a bare calendar day, no time and no zone.
  baptismDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /**
   * Scanned off the applicant's own ID card. An unverified claim: it is stored
   * in `claimed_digital_id` and grants nothing, so the charset limit below is
   * about keeping junk out of the admin table, not about trusting the value.
   */
  claimedDigitalId: z
    .string()
    .trim()
    .max(64)
    .regex(/^[A-Za-z0-9-]+$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  turnstileToken: z.string().optional(),
})

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))

  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 })
  }

  const {
    firstName,
    lastName,
    mobile,
    email,
    homeAddress,
    churchId,
    locale,
    baptismDate,
    claimedDigitalId,
    turnstileToken,
  } = parsed.data

  const ip = clientIp(request.headers)
  const ipHash = hashIp(ip)

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return NextResponse.json({ error: "verification_failed" }, { status: 403 })
  }

  if (!(await checkRateLimit(ipHash))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 })
  }

  const { error } = await createAdminClient().rpc("submit_member_signup", {
    p_first_name: firstName,
    p_last_name: lastName,
    p_mobile: mobile,
    p_email: email,
    p_home_address: homeAddress ?? null,
    p_church_id: churchId ?? null,
    p_locale: locale ?? null,
    p_baptism_date: baptismDate ?? null,
    p_claimed_digital_id: claimedDigitalId ?? null,
  })

  // Shares the sliding window with /api/lookup on purpose: both are anonymous
  // endpoints that read or write the member table, and someone probing one
  // should not get a fresh budget by switching to the other. `found` is false
  // because nothing was looked up — the column records a hit, not an outcome.
  await recordLookupAttempt(ipHash, email, false)

  if (error) {
    return NextResponse.json({ error: "signup_failed" }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}
