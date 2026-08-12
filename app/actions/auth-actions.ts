"use server"

import { headers } from "next/headers"
import { z } from "zod"

import { publicEnv } from "@/lib/env"
import { isValidOtp } from "@/lib/otp"
import {
  checkRateLimit,
  clientIp,
  hashEmail,
  hashIp,
  recordLookupAttempt,
  secondsSinceLastAttempt,
  verifyTurnstile,
} from "@/lib/security"
import { createClient } from "@/lib/supabase/server"
import { safeNextPath } from "@/lib/auth"
import { RESEND_COOLDOWN_SECONDS } from "@/lib/otp"

/**
 * Sign-in server actions: Google OAuth, and the 6-digit email code.
 *
 * All three run on the server so session cookies are written by the SSR client
 * and the service-role rate-limit checks never touch the browser bundle.
 *
 * Copy discipline (spec §6): a code or token is never logged, and a full email
 * is never returned in a way that reveals whether it belongs to a member. Send
 * and verify both return the SAME shape regardless of membership.
 */

/** Where to land after auth. Always validated to a relative path. */
function resolveNext(next: string | undefined): string {
  return safeNextPath(next ?? null) ?? ""
}

function buildCallbackUrl(next: string): string {
  const origin = publicEnv.NEXT_PUBLIC_SITE_URL ?? ""
  // Fall back to a relative callback when no canonical origin is configured
  // (local dev); Supabase resolves it against the request host.
  const base = origin || "http://localhost:3000"
  const url = new URL("/auth/callback", base)
  if (next) url.searchParams.set("next", next)
  return origin ? url.toString() : url.pathname + url.search
}

// ---------------------------------------------------------------------------
// Google OAuth
// ---------------------------------------------------------------------------

export type GoogleSignInResult =
  | { ok: true; url: string }
  | { ok: false; message: string }

/**
 * Start Google OAuth and hand the consent URL back to the client to navigate
 * to. `skipBrowserRedirect` keeps the redirect on our side so the PKCE verifier
 * cookie is written by the SSR client before we leave the page.
 *
 * `prompt: "select_account"` so a member on a shared phone can choose which
 * Google account to use rather than being silently logged in as whoever used it
 * last.
 */
export async function startGoogleSignIn(
  next?: string
): Promise<GoogleSignInResult> {
  const supabase = await createClient()
  const redirectTo = buildCallbackUrl(resolveNext(next))

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: { prompt: "select_account" },
    },
  })

  if (error || !data?.url) {
    return { ok: false, message: "We couldn't start Google sign-in. Try again." }
  }

  return { ok: true, url: data.url }
}

// ---------------------------------------------------------------------------
// 6-digit email code
// ---------------------------------------------------------------------------

const sendSchema = z.object({
  email: z.email().trim().max(255),
  next: z.string().optional(),
  turnstileToken: z.string().optional(),
})

export type SendCodeResult =
  | { ok: true }
  | { ok: false; retryAfterSeconds: number; message: string }
  | { ok: false; message: string }

/**
 * Email a sign-in code.
 *
 * Returns the identical `{ ok: true }` whether or not the address is on a
 * member record (spec §4.3/§6) — a non-member simply never receives an email.
 * The only non-ok results are ones any caller could hit: a failed challenge, a
 * cooldown, or a rate limit. None of them reveal membership.
 */
export async function sendEmailCode(input: {
  email: string
  next?: string
  turnstileToken?: string
}): Promise<SendCodeResult> {
  const parsed = sendSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, message: "Enter a valid email address." }
  }

  const { email, next, turnstileToken } = parsed.data
  const requestHeaders = await headers()
  const ip = clientIp(requestHeaders)

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return { ok: false, message: "Verification failed. Reload the page and try again." }
  }

  const ipKey = hashIp(ip, "otp")
  const emailKey = hashEmail(email, "otp")

  // 60-second resend cooldown, per email. Checked before the window limit so a
  // member tapping twice gets an accurate "wait N seconds", not a vague block.
  const since = await secondsSinceLastAttempt(emailKey)
  if (since !== null && since < RESEND_COOLDOWN_SECONDS) {
    const wait = RESEND_COOLDOWN_SECONDS - since
    return {
      ok: false,
      retryAfterSeconds: wait,
      message: `Wait ${wait}s before requesting another code.`,
    }
  }

  // Per-email and per-IP window limits (spec §4.3). Either tripping is a hard
  // stop with the same generic copy.
  if (
    !(await checkRateLimit(emailKey, "otp")) ||
    !(await checkRateLimit(ipKey, "otp"))
  ) {
    return {
      ok: false,
      retryAfterSeconds: 60,
      message: "Too many code requests. Wait a few minutes and try again.",
    }
  }

  const supabase = await createClient()
  const emailRedirectTo = publicEnv.NEXT_PUBLIC_SITE_URL
    ? buildCallbackUrl(resolveNext(next))
    : undefined

  // shouldCreateUser:true is deliberate: a member has no auth.users row until
  // their first sign-in. The callback's active-member check is what stops a
  // stranger — an orphan auth user can read nothing and is signed straight out.
  await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, emailRedirectTo },
  })

  // Record the send under BOTH keys so the cooldown and both windows see it.
  // `found` is meaningless here (nothing was looked up); it records the event.
  await recordLookupAttempt(emailKey, "otp-send", false)
  await recordLookupAttempt(ipKey, "otp-send", false)

  // Identical success regardless of the signInWithOtp outcome — a disabled
  // signup or an unknown address must not read differently from a real send.
  return { ok: true }
}

const verifySchema = z.object({
  email: z.email().trim().max(255),
  token: z.string().trim(),
  next: z.string().optional(),
})

export type VerifyCodeResult =
  | { ok: true; redirectTo: string }
  | { ok: false; message: string }

/**
 * Verify a typed 6-digit code and establish the session.
 *
 * On success the SSR client has set the session cookies; we return where to go
 * next and let the client navigate (a full load, so the refreshed cookies are
 * sent). Membership is NOT decided here — the same active-member gate the OAuth
 * callback uses runs in /auth/callback via a redirect target, so both paths
 * share one gate. To keep that single source of truth, we send verified users
 * through /auth/callback with no code, which re-checks membership.
 */
export async function verifyEmailCode(input: {
  email: string
  token: string
  next?: string
}): Promise<VerifyCodeResult> {
  const parsed = verifySchema.safeParse(input)
  if (!parsed.success || !isValidOtp(parsed.data.token)) {
    return { ok: false, message: "Enter the 6-digit code from your email." }
  }

  const { email, token, next } = parsed.data
  const supabase = await createClient()

  const { error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  })

  if (error) {
    // Supabase invalidates the code after its own attempt cap; we surface a
    // plain next step rather than the raw reason, and never echo the code.
    const expired = /expired|invalid/i.test(error.message)
    return {
      ok: false,
      message: expired
        ? "That code is wrong or expired. Send a new one."
        : "We couldn't verify that code. Send a new one.",
    }
  }

  // Session is set. Hand off to the shared membership gate.
  const nextPath = resolveNext(next)
  const redirectTo = `/auth/post-signin${
    nextPath ? `?next=${encodeURIComponent(nextPath)}` : ""
  }`
  return { ok: true, redirectTo }
}
