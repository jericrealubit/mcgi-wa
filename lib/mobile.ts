/**
 * Mobile number normalization — the TypeScript twin of
 * public.normalize_mobile_input() in supabase/migrations/0001_init.sql.
 *
 * Both sides must agree, otherwise a member who registers by phone number
 * silently fails to match. Keep these in sync.
 *
 *   0412 345 678    -> 61412345678
 *   +61 412 345 678 -> 61412345678
 *   61412345678     -> 61412345678
 *
 * Returns null for anything too short to be a phone number, which is what
 * stops a member ID like "M21060436E" from stray-matching someone's mobile.
 */
export function normalizeMobile(input: string | null | undefined): string | null {
  const digits = (input ?? "").replace(/\D/g, "")

  if (digits.length < 9) return null
  if (digits.startsWith("0")) return `61${digits.slice(1)}`

  return digits
}

/**
 * The physical member ID QR encodes JSON: {"publicDigitalId":"M21060436E"}.
 * Some scanners hand back the bare ID instead, so accept either.
 */
export function parseScannedId(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (parsed && typeof parsed === "object" && "publicDigitalId" in parsed) {
      const value = (parsed as { publicDigitalId: unknown }).publicDigitalId
      if (typeof value === "string" && value.trim()) return value.trim()
    }
  } catch {
    // Not JSON — fall through and treat the payload as a bare ID.
  }

  return /^[A-Za-z0-9-]{4,32}$/.test(trimmed) ? trimmed : null
}
