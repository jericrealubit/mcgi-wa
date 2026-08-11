/**
 * Postgres / PostgREST errors → copy an admin screen can put in front of a person.
 *
 * The named guards come from supabase/migrations/0002_privilege_guards.sql,
 * which raises stable machine-readable messages (`insufficient_role_to_...`)
 * precisely so the UI can map them without parsing prose. If you rename one
 * there, rename it here — a missed rename degrades to the generic fallback
 * rather than breaking, so nothing will fail loudly.
 *
 * Every case here is a "shouldn't happen": the nav hides links and each screen
 * hides controls the viewer's role can't use. A guard firing means the UI and
 * the database disagree, so the copy explains the rule, not the bug.
 */

type PostgresErrorLike = {
  message?: unknown
  code?: unknown
}

/**
 * Exception name raised by the SQL trigger → sentence.
 *
 * Matched by substring: PostgREST wraps the raise in its own envelope, so the
 * message is usually the bare name but is not guaranteed to be.
 */
const GUARD_COPY: Record<string, string> = {
  insufficient_role_to_confirm_payment:
    "Only a secretary or above can confirm payments.",
  insufficient_role_to_change_role: "Only a super admin can change roles.",
  cannot_change_own_role: "You can't change your own role.",
  insufficient_role_to_change_group:
    "Only an admin can move a member between groups.",
  public_digital_id_is_managed: "Member IDs can only be changed by an admin.",
  auth_user_id_is_managed:
    "Sign-in links are managed automatically and can't be edited.",
  insufficient_role_to_create_privileged_profile:
    "Only a super admin can create a privileged account.",
  // 0003_member_signup.sql
  insufficient_role_to_change_status:
    "Only an admin can approve or reject an application.",
  insufficient_role_to_create_active_profile:
    "Only staff can create a member directly.",
  insufficient_role_to_approve_signup:
    "Only an admin can approve or reject an application.",
  public_digital_id_required:
    "Give them a member ID from their physical card before approving.",
  // 0004. The likely cause is a scanned card that belongs to someone already
  // on the roll, so the copy says what that means rather than "duplicate key".
  public_digital_id_taken:
    "That member ID already belongs to someone else — they may already be a member. Check the card before approving.",
  signup_not_pending:
    "That application has already been dealt with. Refresh to see where it landed.",
  signup_not_found: "That application could not be found.",
}

function readError(error: unknown): { message: string; code: string } {
  if (typeof error === "string") return { message: error, code: "" }

  if (error && typeof error === "object") {
    const { message, code } = error as PostgresErrorLike
    return {
      message: typeof message === "string" ? message : "",
      code: typeof code === "string" ? code : "",
    }
  }

  return { message: "", code: "" }
}

/**
 * Turn anything thrown by a Supabase call into one plain sentence.
 *
 * Accepts `unknown` because the caller may hold a `PostgrestError`, an `Error`,
 * or whatever a `catch` handed it, and shouldn't have to narrow first.
 */
export function describePostgresError(error: unknown): string {
  const { message, code } = readError(error)

  // Named guards first: they are all raised with errcode 42501, so the generic
  // 42501 branch below would otherwise swallow every one of them.
  for (const [guard, copy] of Object.entries(GUARD_COPY)) {
    if (message.includes(guard)) return copy
  }

  if (code === "23505") return "That already exists."

  if (code === "42501" || message.toLowerCase().includes("row-level security")) {
    return "You don't have access to that record."
  }

  // Deliberate: the raw Postgres message is never returned. It names tables,
  // columns, and constraints, and this string goes to the browser — that is
  // schema disclosure to anyone who can provoke an error. Log the original
  // server-side if you need to debug it; the user gets this.
  return "Something went wrong. Please try again."
}
