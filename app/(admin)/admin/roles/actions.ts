"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describePostgresError } from "@/lib/admin-errors"
import { requireRole } from "@/lib/auth"
import { ROLE_LABELS } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { AppRole, GroupRow, ProfileRow } from "@/lib/types/database"

/**
 * Role assignment and deacon→group mapping for /admin/roles.
 *
 * Most of this screen's enforcement is in Postgres:
 * `guard_profile_privileges()` (0002_privilege_guards.sql) raises
 * `insufficient_role_to_change_role` for anyone below super_admin and
 * `cannot_change_own_role` for a self-edit, both with SQLSTATE 42501, and
 * `deacon_groups` is gated by the "admins manage deacon assignments" policy.
 *
 * Three rules exist ONLY here, because nothing in the database expresses them:
 *
 *   1. There must always be at least one super_admin. Demoting the last one is
 *      an unrecoverable lockout — no remaining account could grant the role
 *      back, and the only fix would be a manual SQL session against the
 *      database. Counted below before every super_admin demotion.
 *   2. Demoting someone out of `deacon` clears their `deacon_groups` rows.
 *      The table has no FK to the role, so orphaned assignments survive the
 *      demotion invisibly and silently restore oversight if that person is
 *      ever promoted back to deacon.
 *   3. `deacon_groups` rows may only be written for a profile that is actually
 *      a deacon — same reason. A stale tab could otherwise write an assignment
 *      for a member that lies dormant until a later promotion activates it.
 */

export type RoleActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

/**
 * The six `app_role` values, spelled out rather than derived, so a change to
 * the enum has to be made deliberately in both places.
 */
const roleSchema = z.enum([
  "member",
  "group_servant",
  "secretary",
  "deacon",
  "admin",
  "super_admin",
])

const setMemberRoleSchema = z.object({
  profileId: z.uuid(),
  role: roleSchema,
})

const deaconGroupSchema = z.object({
  deaconId: z.uuid(),
  groupId: z.uuid(),
})

/** What the action re-reads before it acts — never the hidden fields the form posted. */
type TargetProfile = Pick<
  ProfileRow,
  "id" | "first_name" | "last_name" | "role"
>

type GroupSummary = Pick<GroupRow, "id" | "group_number" | "group_name">

const TARGET_COLUMNS = "id, first_name, last_name, role"

function fullName(profile: TargetProfile): string {
  return `${profile.first_name} ${profile.last_name}`
}

function groupLabel(group: GroupSummary): string {
  return `Group ${group.group_number} — ${group.group_name}`
}

/**
 * PostgREST surfaces a composite-PK conflict as SQLSTATE 23505. For an
 * "assign this group" button that is not a failure, it is the state the user
 * asked for, so the caller reports success.
 */
function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  return (error as { code?: unknown }).code === "23505"
}

/**
 * Change a member's role.
 *
 * `input` is an object rather than positional args because both fields are
 * strings and swapping them at a call site would silently address the wrong
 * row — with the role of a uuid, zod would reject it, but the reverse is the
 * kind of mistake worth designing out on a screen that hands out power.
 */
export async function setMemberRole(input: {
  profileId: string
  role: AppRole
}): Promise<RoleActionResult> {
  const parsed = setMemberRoleSchema.safeParse(input)

  if (!parsed.success) {
    return { ok: false, message: "That role change isn't valid." }
  }

  // Defence in depth in front of guard_profile_privileges(): turns an
  // under-ranked caller into a redirect rather than a toast.
  const { profile: viewer } = await requireRole("super_admin")

  const { profileId, role } = parsed.data

  // The trigger rejects this too (`cannot_change_own_role`). Checking here
  // just means the message is precise and the row is never touched — the UI
  // check is convenience, the trigger is truth.
  if (profileId === viewer.id) {
    return { ok: false, message: "You can't change your own role." }
  }

  // Anon-key client (PLAN.md §8.3): RLS scopes every statement below to what
  // this viewer may see, so there is deliberately no extra filter here.
  const supabase = await createClient()

  // Re-read: the role rendered in the table may be stale, and every decision
  // below (last super admin, deacon cleanup) keys off the *current* role.
  const { data: target, error: readError } = await supabase
    .from("profiles")
    .select(TARGET_COLUMNS)
    .eq("id", profileId)
    .maybeSingle<TargetProfile>()

  if (readError) {
    return { ok: false, message: describePostgresError(readError) }
  }

  // Gone, or RLS put it out of reach. Both read the same from here, and
  // neither should confirm which one it was.
  if (!target) {
    return { ok: false, message: "That member could not be found." }
  }

  const name = fullName(target)

  if (target.role === role) {
    return {
      ok: false,
      message: `${name} already has the ${ROLE_LABELS[role].toLowerCase()} role.`,
    }
  }

  // Rule 1. Only reachable when demoting *another* super admin, which the
  // self-check above already makes safe in practice — but this is the check
  // that has to hold if that ever changes, and getting it wrong bricks the
  // installation.
  if (target.role === "super_admin") {
    const { count, error: countError } = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "super_admin")

    // A failed count and a genuine zero both arrive as `count: null`. Refuse
    // on either: proceeding on an unknown count is exactly the lockout.
    if (countError || count === null) {
      return {
        ok: false,
        message:
          "We couldn't check how many super admins are left, so nothing was changed.",
      }
    }

    if (count <= 1) {
      return {
        ok: false,
        message: "There must always be at least one super admin.",
      }
    }
  }

  // Rule 2, deliberately BEFORE the role update.
  //
  // Either order can fail halfway. Clearing first and then failing the update
  // leaves a deacon with no groups — loud, because the screen flags exactly
  // that, and one click to repair. Updating first and then failing the delete
  // leaves an orphaned assignment on a non-deacon, which nothing displays and
  // which reactivates on a future promotion. Fail towards the visible one.
  const clearsAssignments = target.role === "deacon" && role !== "deacon"

  if (clearsAssignments) {
    const { error: cleanupError } = await supabase
      .from("deacon_groups")
      .delete()
      .eq("deacon_id", profileId)

    if (cleanupError) {
      return { ok: false, message: describePostgresError(cleanupError) }
    }
  }

  const { data: updated, error: writeError } = await supabase
    .from("profiles")
    .update({ role })
    .eq("id", profileId)
    // Optimistic concurrency: only write if the row still holds the role this
    // decision was made against. Another super admin moving it in between
    // matches nothing here rather than being silently overwritten.
    .eq("role", target.role)
    .select("id")
    .maybeSingle<Pick<ProfileRow, "id">>()

  if (writeError) {
    return { ok: false, message: describePostgresError(writeError) }
  }

  if (!updated) {
    return {
      ok: false,
      message: "Someone else changed this member's role first. Refresh to see it.",
    }
  }

  revalidatePath("/admin/roles")

  return {
    ok: true,
    message: clearsAssignments
      ? `${name}'s role is now ${ROLE_LABELS[role]}. Their group assignments were removed.`
      : `${name}'s role is now ${ROLE_LABELS[role]}.`,
  }
}

/**
 * Read the deacon and the group an assignment action names, enforcing rule 3.
 *
 * Returns a message instead of throwing so both callers can hand it straight
 * back as `{ ok: false }`.
 */
async function readAssignmentTargets(
  supabase: Awaited<ReturnType<typeof createClient>>,
  deaconId: string,
  groupId: string
): Promise<
  | { ok: true; deacon: TargetProfile; group: GroupSummary }
  | { ok: false; message: string }
> {
  const [profileResult, groupResult] = await Promise.all([
    supabase
      .from("profiles")
      .select(TARGET_COLUMNS)
      .eq("id", deaconId)
      .maybeSingle<TargetProfile>(),
    supabase
      .from("groups")
      .select("id, group_number, group_name")
      .eq("id", groupId)
      .maybeSingle<GroupSummary>(),
  ])

  if (profileResult.error) {
    return { ok: false, message: describePostgresError(profileResult.error) }
  }

  if (groupResult.error) {
    return { ok: false, message: describePostgresError(groupResult.error) }
  }

  if (!profileResult.data) {
    return { ok: false, message: "That member could not be found." }
  }

  if (!groupResult.data) {
    return { ok: false, message: "That group could not be found." }
  }

  return { ok: true, deacon: profileResult.data, group: groupResult.data }
}

/** Give a deacon oversight of one more group. */
export async function assignDeaconGroup(input: {
  deaconId: string
  groupId: string
}): Promise<RoleActionResult> {
  const parsed = deaconGroupSchema.safeParse(input)

  if (!parsed.success) {
    return { ok: false, message: "That assignment isn't valid." }
  }

  await requireRole("super_admin")

  const { deaconId, groupId } = parsed.data
  const supabase = await createClient()

  const targets = await readAssignmentTargets(supabase, deaconId, groupId)
  if (!targets.ok) return targets

  // Rule 3. deacon_groups has no constraint tying a row to the deacon role, so
  // this is the only thing stopping a stale tab from writing an assignment
  // that lies dormant until a later promotion switches it on.
  if (targets.deacon.role !== "deacon") {
    return {
      ok: false,
      message: `${fullName(targets.deacon)} is no longer a deacon, so groups can't be assigned to them.`,
    }
  }

  const { error } = await supabase
    .from("deacon_groups")
    .insert({ deacon_id: deaconId, group_id: groupId })

  if (error && !isUniqueViolation(error)) {
    return { ok: false, message: describePostgresError(error) }
  }

  revalidatePath("/admin/roles")

  // A duplicate lands here too: the deacon oversees the group either way, and
  // reporting a failure for a state the user asked for would just be noise.
  return {
    ok: true,
    message: `${fullName(targets.deacon)} now oversees ${groupLabel(targets.group)}.`,
  }
}

/**
 * Take one group back off a deacon.
 *
 * No role check here, unlike the insert: removing an assignment can only ever
 * reduce access, and refusing to clean up after a stale row would leave the
 * orphan this screen exists to prevent.
 */
export async function removeDeaconGroup(input: {
  deaconId: string
  groupId: string
}): Promise<RoleActionResult> {
  const parsed = deaconGroupSchema.safeParse(input)

  if (!parsed.success) {
    return { ok: false, message: "That assignment isn't valid." }
  }

  await requireRole("super_admin")

  const { deaconId, groupId } = parsed.data
  const supabase = await createClient()

  const targets = await readAssignmentTargets(supabase, deaconId, groupId)
  if (!targets.ok) return targets

  const { error } = await supabase
    .from("deacon_groups")
    .delete()
    .eq("deacon_id", deaconId)
    .eq("group_id", groupId)

  if (error) {
    return { ok: false, message: describePostgresError(error) }
  }

  revalidatePath("/admin/roles")

  return {
    ok: true,
    message: `${fullName(targets.deacon)} no longer oversees ${groupLabel(targets.group)}.`,
  }
}
