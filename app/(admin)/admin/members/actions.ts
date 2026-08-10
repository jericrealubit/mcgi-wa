"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describePostgresError } from "@/lib/admin-errors"
import { requireStaff } from "@/lib/auth"
import { ROLE_LABELS, isAdmin, isSuperAdmin } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { AppRole, ProfileRow } from "@/lib/types/database"

/**
 * Member edits for /admin/members.
 *
 * The enforcement lives in Postgres. `profiles_guard_privileges`
 * (0002_privilege_guards.sql) decides, column by column, what the caller may
 * change:
 *
 *   role              super_admin only, and never their own row
 *   group_id          admin and above
 *   public_digital_id admin and above (not editable from this screen at all)
 *   auth_user_id      nobody — link_auth_user() owns it
 *
 * and RLS ("staff manages scoped profiles", `oversees_group(group_id)`) decides
 * which rows are reachable in the first place. The role checks below mirror
 * that trigger so a staff member gets a sentence instead of a 42501, but they
 * are convenience: every failure path still runs through
 * describePostgresError() because the trigger is the truth and this file is a
 * copy of it.
 *
 * `mobile_normalized` is deliberately never written. The
 * `profiles_normalize_mobile` trigger derives it from `mobile_number`, and a
 * value written from here would drift from the SQL normaliser the moment the
 * two disagree.
 */

export type MemberActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

/**
 * The editable slice of a profile. Every field but `id` is optional: the caller
 * sends only what it is actually changing, so saving a name can never rewrite a
 * role that happened to be sitting in a stale form.
 */
export type UpdateMemberInput = {
  id: string
  firstName?: string
  lastName?: string
  mobileNumber?: string
  email?: string
  homeAddress?: string
  role?: AppRole
  /** null clears the group. `undefined` means "don't touch it". */
  groupId?: string | null
}

/**
 * Mirrors the `app_role` enum in 0001_init.sql. Spelled out as a tuple rather
 * than derived, because zod needs the literal union and an unrecognised value
 * must be rejected here rather than sent to Postgres as an enum literal.
 */
const ROLE_VALUES = [
  "member",
  "group_servant",
  "secretary",
  "deacon",
  "admin",
  "super_admin",
] as const satisfies readonly AppRole[]

/** Optional free text: trimmed, capped, and stored as NULL rather than "". */
function optionalText(max: number, tooLong: string) {
  return z
    .string()
    .trim()
    .max(max, tooLong)
    .transform((value) => (value.length === 0 ? null : value))
}

const emailSchema = z
  .string()
  .trim()
  .max(255, "Keep the email to 255 characters or fewer.")
  // Lowercased because profiles_email_lower_idx is a lower(email) unique index
  // and link_auth_user() matches on lower(email) too.
  .transform((value) => (value.length === 0 ? null : value.toLowerCase()))
  .refine(
    (value) => value === null || z.email().safeParse(value).success,
    "Enter a valid email address, or leave it blank."
  )

const updateMemberSchema = z.object({
  id: z.uuid(),
  firstName: z
    .string()
    .trim()
    .min(1, "A first name is required.")
    .max(100, "Keep the first name to 100 characters or fewer.")
    .optional(),
  lastName: z
    .string()
    .trim()
    .min(1, "A last name is required.")
    .max(100, "Keep the last name to 100 characters or fewer.")
    .optional(),
  mobileNumber: optionalText(
    40,
    "Keep the mobile number to 40 characters or fewer."
  ).optional(),
  email: emailSchema.optional(),
  homeAddress: optionalText(
    500,
    "Keep the address to 500 characters or fewer."
  ).optional(),
  role: z.enum(ROLE_VALUES).optional(),
  groupId: z.uuid().nullable().optional(),
})

/** The columns we re-read before writing, so we can diff against them. */
type CurrentMember = Pick<
  ProfileRow,
  | "id"
  | "first_name"
  | "last_name"
  | "mobile_number"
  | "email"
  | "home_address"
  | "role"
  | "group_id"
>

type MemberUpdate = Partial<Omit<CurrentMember, "id">>

const CURRENT_COLUMNS =
  "id, first_name, last_name, mobile_number, email, home_address, role, group_id"

/** email and mobile_normalized are both UNIQUE; PostgREST reports 23505. */
function isDuplicate(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505"
  )
}

/**
 * Update one member.
 *
 * Returns `{ ok, message }` rather than throwing: every caller is a toast, and
 * an unhandled throw in a server action shows the user a blank error overlay.
 */
export async function updateMember(
  input: UpdateMemberInput
): Promise<MemberActionResult> {
  // Any staff role may edit contact details; the column guards below and in the
  // database decide the rest. This gate only stops a member reaching the action
  // at all, and redirects rather than erroring when it does.
  const { profile: viewer } = await requireStaff()

  const parsed = updateMemberSchema.safeParse(input)

  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Check the details and try again.",
    }
  }

  const { id, ...fields } = parsed.data

  // Anon-key client (PLAN.md §8.3). RLS scopes both the read and the write to
  // the groups this viewer oversees, so there is deliberately no group filter
  // here — adding one would duplicate `oversees_group()` and disagree with it.
  const supabase = await createClient()

  // Re-read before writing. The row on screen may be minutes old, and the id
  // came from the browser, so nothing about it is trusted yet.
  const { data: current, error: readError } = await supabase
    .from("profiles")
    .select(CURRENT_COLUMNS)
    .eq("id", id)
    .maybeSingle<CurrentMember>()

  if (readError) {
    return { ok: false, message: describePostgresError(readError) }
  }

  // Either the member is gone or RLS puts them out of reach. Both read the same
  // from here, and neither should tell the viewer which one it was.
  if (!current) {
    return { ok: false, message: "That member could not be found." }
  }

  // Keep only what actually changes. This mirrors the trigger's
  // `is distinct from` tests: re-sending a role that is already set is not a
  // role change to Postgres, so it should not be one here either.
  const update: MemberUpdate = {}

  if (fields.firstName !== undefined && fields.firstName !== current.first_name) {
    update.first_name = fields.firstName
  }
  if (fields.lastName !== undefined && fields.lastName !== current.last_name) {
    update.last_name = fields.lastName
  }
  if (
    fields.mobileNumber !== undefined &&
    fields.mobileNumber !== current.mobile_number
  ) {
    update.mobile_number = fields.mobileNumber
  }
  if (fields.email !== undefined && fields.email !== current.email) {
    update.email = fields.email
  }
  if (
    fields.homeAddress !== undefined &&
    fields.homeAddress !== current.home_address
  ) {
    update.home_address = fields.homeAddress
  }
  if (fields.role !== undefined && fields.role !== current.role) {
    update.role = fields.role
  }
  if (fields.groupId !== undefined && fields.groupId !== current.group_id) {
    update.group_id = fields.groupId
  }

  if (Object.keys(update).length === 0) {
    return { ok: true, message: "No changes to save." }
  }

  // The two privileged columns this screen can reach, checked in the same order
  // and with the same rules as guard_profile_privileges().
  if (update.role !== undefined) {
    if (!isSuperAdmin(viewer.role)) {
      return { ok: false, message: "Only a super admin can change roles." }
    }
    if (current.id === viewer.id) {
      return { ok: false, message: "You can't change your own role." }
    }
  }

  if ("group_id" in update && !isAdmin(viewer.role)) {
    return {
      ok: false,
      message: "Only an admin can move a member between groups.",
    }
  }

  // `deacon_groups` has no FK to profiles.role, so a demotion out of deacon
  // leaves assignments that nothing displays and that silently restore
  // oversight if the person is ever promoted back. Same rule as
  // setMemberRole() in /admin/roles/actions.ts, and deliberately duplicated
  // rather than shared: each screen's action stays self-contained.
  //
  // Deliberately BEFORE the role update, for the same reason as there. Clearing
  // first and then failing the update leaves a deacon with no groups — loud,
  // because /admin/roles flags exactly that. Updating first and then failing the
  // delete leaves an invisible orphan that reactivates on a later promotion.
  const clearsAssignments = update.role !== undefined && current.role === "deacon"

  if (clearsAssignments) {
    const { error: cleanupError } = await supabase
      .from("deacon_groups")
      .delete()
      .eq("deacon_id", id)

    if (cleanupError) {
      return { ok: false, message: describePostgresError(cleanupError) }
    }
  }

  const { data: updated, error: writeError } = await supabase
    .from("profiles")
    .update(update)
    .eq("id", id)
    .select("id")
    .maybeSingle<Pick<ProfileRow, "id">>()

  if (writeError) {
    if (isDuplicate(writeError)) {
      return {
        ok: false,
        message: "Another member already uses that email or mobile number.",
      }
    }
    return { ok: false, message: describePostgresError(writeError) }
  }

  // An UPDATE whose USING clause fails matches nothing instead of erroring, so
  // a missing row here means RLS refused it — not that the write succeeded.
  if (!updated) {
    return { ok: false, message: "You don't have access to that member." }
  }

  revalidatePath("/admin/members")

  // The deacon assignment section on /admin/roles is now one row lighter, and
  // it is the only screen that renders those rows.
  if (clearsAssignments) {
    revalidatePath("/admin/roles")
  }

  if (update.role !== undefined) {
    return {
      ok: true,
      message: clearsAssignments
        ? `Role changed to ${ROLE_LABELS[update.role]}. Their group assignments were removed.`
        : `Role changed to ${ROLE_LABELS[update.role]}.`,
    }
  }

  if ("group_id" in update) {
    return {
      ok: true,
      message: update.group_id ? "Group updated." : "Member removed from their group.",
    }
  }

  return { ok: true, message: "Member details updated." }
}
