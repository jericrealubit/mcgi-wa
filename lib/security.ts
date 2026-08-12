import "server-only"

import { createHash } from "node:crypto"

import { serverEnv } from "@/lib/env"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Which endpoint a rate-limit budget belongs to.
 *
 * These used to share one bucket keyed on the IP alone, which had two bad
 * consequences:
 *
 *   1. Signing in ate the budget that event registration needed, and vice
 *      versa. Somebody mistyping their email three times on /login could
 *      lock themselves out of scanning their ID.
 *   2. Far worse: at an event the whole venue is behind ONE public IP. A
 *      single shared allowance of 12 per 10 minutes meant the thirteenth
 *      person in the queue was refused — on the app's primary use case.
 *
 * The scope is folded into the hash, so each endpoint gets an independent
 * bucket for free, with no schema change and no way to correlate the two.
 */
export type RateScope = "lookup" | "signup" | "login" | "otp"

/**
 * Per-scope allowances. Tuned to the human behaviour behind each endpoint,
 * not to a single number that has to suit all of them.
 *
 * Turnstile is the real defence against scripted abuse; these numbers exist to
 * bound the damage when it is misconfigured or bypassed. Set the Turnstile
 * keys before relying on them.
 */
export const RATE_LIMITS: Record<
  RateScope,
  { maxAttempts: number; windowMinutes: number }
> = {
  /**
   * Event registration. Sized for a queue of people on one venue WiFi, all
   * sharing a public IP — the limit has to clear a whole hall, not one
   * person. Raise it if a large event ever bumps into it.
   */
  lookup: { maxAttempts: 240, windowMinutes: 10 },

  /**
   * Membership applications. Rare, and each one writes a row a human then has
   * to read, so this stays tight. A family applying from one phone still fits.
   */
  signup: { maxAttempts: 10, windowMinutes: 10 },

  /**
   * Staff sign-in email check. Generous enough that nobody typing their own
   * address wrong a few times gets stuck, tight enough that the endpoint is
   * not a comfortable way to walk the membership roll.
   */
  login: { maxAttempts: 20, windowMinutes: 10 },

  /**
   * Sending a 6-digit sign-in code. Keyed per email AND per IP (two separate
   * records per send), so neither one address nor one network can be used to
   * spray codes. A member legitimately re-requesting a code a few times fits;
   * the 60s cooldown (see RESEND_COOLDOWN_SECONDS in lib/otp.ts) is the tighter
   * near-term guard, this window bounds the day.
   */
  otp: { maxAttempts: 15, windowMinutes: 10 },
}

/**
 * Cloudflare Turnstile verification.
 *
 * If no secret is configured (local dev), this is a no-op so the flow stays
 * testable — but it must be set in production, since the lookup and email
 * endpoints are otherwise guarded only by the limits above.
 */
export async function verifyTurnstile(
  token: string | undefined,
  remoteIp: string | null
): Promise<boolean> {
  const secret = serverEnv().TURNSTILE_SECRET_KEY
  if (!secret) return true
  if (!token) return false

  const body = new FormData()
  body.append("secret", secret)
  body.append("response", token)
  if (remoteIp) body.append("remoteip", remoteIp)

  try {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body }
    )
    const data = (await res.json()) as { success?: boolean }
    return data.success === true
  } catch {
    return false
  }
}

/** Best-effort client IP behind Cloudflare / a proxy. */
export function clientIp(headers: Headers): string | null {
  return (
    headers.get("cf-connecting-ip") ??
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null
  )
}

/**
 * Never store a raw address — only a salted hash, scoped to one endpoint.
 *
 * Including the scope in the digest is what separates the buckets. It also
 * means the stored hashes cannot be joined across endpoints to profile one
 * visitor's behaviour.
 */
export function hashIp(ip: string | null, scope: RateScope): string {
  return createHash("sha256")
    .update(`${serverEnv().IP_HASH_SALT}:${scope}:${ip ?? "unknown"}`)
    .digest("hex")
}

/**
 * Salted hash of an email, for per-email rate limiting.
 *
 * The email is lower-cased and trimmed first so "A@x.com" and "a@x.com " share
 * one bucket — otherwise capitalising a letter would reset the limit. Stored in
 * the same `ip_hash` column as the IP hashes; the scope prefix keeps the two
 * kinds of key from ever colliding, and a raw address is never written.
 */
export function hashEmail(email: string, scope: RateScope): string {
  const normalized = email.trim().toLowerCase()
  return createHash("sha256")
    .update(`${serverEnv().IP_HASH_SALT}:${scope}:email:${normalized}`)
    .digest("hex")
}

/**
 * Sliding-window rate limit, backed by lookup_attempts.
 *
 * `ipHash` must come from hashIp() with the SAME scope passed here, or the
 * count is read from a bucket nothing writes to and the limit never triggers.
 */
export async function checkRateLimit(
  ipHash: string,
  scope: RateScope
): Promise<boolean> {
  const { maxAttempts, windowMinutes } = RATE_LIMITS[scope]

  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString()

  const { count, error } = await createAdminClient()
    .from("lookup_attempts")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("attempted_at", since)

  // Fail open on an infrastructure error — a member at the venue shouldn't be
  // blocked because the audit table is unhappy. Turnstile still guards it.
  if (error) return true

  return (count ?? 0) < maxAttempts
}

export async function recordLookupAttempt(
  ipHash: string,
  identifier: string,
  found: boolean
): Promise<void> {
  await createAdminClient()
    .from("lookup_attempts")
    .insert({ ip_hash: ipHash, identifier: identifier.slice(0, 64), found })
}

/**
 * Seconds since the most recent attempt recorded under `key`, or null if there
 * is none in the window we look back over. Used to enforce the 60-second resend
 * cooldown on sign-in codes: the caller compares this against
 * RESEND_COOLDOWN_SECONDS and reports the remaining wait.
 *
 * Looks back one hour — long enough to cover any cooldown, short enough that the
 * index on (ip_hash, attempted_at) keeps it cheap.
 */
export async function secondsSinceLastAttempt(
  key: string
): Promise<number | null> {
  const since = new Date(Date.now() - 60 * 60_000).toISOString()

  const { data, error } = await createAdminClient()
    .from("lookup_attempts")
    .select("attempted_at")
    .eq("ip_hash", key)
    .gte("attempted_at", since)
    .order("attempted_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ attempted_at: string }>()

  if (error || !data) return null

  return Math.floor((Date.now() - new Date(data.attempted_at).getTime()) / 1000)
}
