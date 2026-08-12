/**
 * Shared constants and validation for the 6-digit sign-in code.
 *
 * Pure and dependency-free so both the client form and the server actions can
 * import it and agree on the same rules — a length mismatch between the two is
 * exactly the kind of bug that only shows up in a member's hands.
 */

/** Supabase email OTP tokens are six digits. */
export const OTP_LENGTH = 6

/**
 * How long a member must wait before requesting another code. Matched to the
 * server-side cooldown enforced in sendEmailCode via secondsSinceLastAttempt,
 * and to the countdown the button shows.
 */
export const RESEND_COOLDOWN_SECONDS = 60

/** Exactly OTP_LENGTH digits, nothing else. */
export function isValidOtp(value: string): boolean {
  return new RegExp(`^\\d{${OTP_LENGTH}}$`).test(value)
}

/** Strip everything but digits and cap at OTP_LENGTH — for input sanitising. */
export function normalizeOtpInput(value: string): string {
  return value.replace(/\D/g, "").slice(0, OTP_LENGTH)
}
