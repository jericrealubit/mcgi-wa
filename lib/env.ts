import { z } from "zod"

/**
 * Fail loudly at boot rather than mysteriously at request time.
 * Server-only values are read lazily so client bundles never touch them.
 */

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  /**
   * Canonical public origin, e.g. https://mcgi.au — no trailing path.
   *
   * The single source of truth for every generated absolute URL (spec §4.6):
   * the OAuth/OTP callback `redirectTo`, `metadataBase`, and the registration
   * QR payloads. Without it those are built from whatever host served the
   * request, so a preview deployment or an IP address mints a callback URL
   * that is not in Supabase's allow list — and Supabase silently substitutes
   * the project Site URL rather than raising an error. Pinning it keeps the
   * allow list to a single entry.
   *
   * Optional: unset falls back to window.location.origin, which is correct
   * in local development.
   */
  NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
})

const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  IP_HASH_SALT: z.string().min(8).default("mcgi-wa-dev-salt"),
})

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
})

let cachedServerEnv: z.infer<typeof serverSchema> | null = null

export function serverEnv() {
  if (!cachedServerEnv) {
    cachedServerEnv = serverSchema.parse({
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
      TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
      IP_HASH_SALT: process.env.IP_HASH_SALT,
    })
  }
  return cachedServerEnv
}
