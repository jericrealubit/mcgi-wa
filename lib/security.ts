import "server-only"

import { createHash } from "node:crypto"

import { serverEnv } from "@/lib/env"
import { createAdminClient } from "@/lib/supabase/admin"

const RATE_LIMIT_MAX_ATTEMPTS = 12
const RATE_LIMIT_WINDOW_MINUTES = 10

/**
 * Cloudflare Turnstile verification.
 *
 * If no secret is configured (local dev), this is a no-op so the flow stays
 * testable — but it must be set before the event goes live, since the lookup
 * endpoint is otherwise an open member-ID oracle.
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

/** Never store a raw address — only a salted hash. */
export function hashIp(ip: string | null): string {
  return createHash("sha256")
    .update(`${serverEnv().IP_HASH_SALT}:${ip ?? "unknown"}`)
    .digest("hex")
}

/**
 * Sliding-window rate limit on member lookups, backed by lookup_attempts.
 * Stops someone from walking the member-ID space to harvest names.
 */
export async function checkRateLimit(ipHash: string): Promise<boolean> {
  const since = new Date(
    Date.now() - RATE_LIMIT_WINDOW_MINUTES * 60_000
  ).toISOString()

  const { count, error } = await createAdminClient()
    .from("lookup_attempts")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gte("attempted_at", since)

  // Fail open on an infrastructure error — a member at the venue shouldn't be
  // blocked because the audit table is unhappy. Turnstile still guards it.
  if (error) return true

  return (count ?? 0) < RATE_LIMIT_MAX_ATTEMPTS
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
