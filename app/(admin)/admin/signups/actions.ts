"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describePostgresError } from "@/lib/admin-errors"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { AppRole } from "@/lib/types/database"

/**
 * Approve / reject membership applications for /admin/signups.
 *
 * Both actions are thin: the decision lives in approve_member_signup() and
 * reject_member_signup() (0003_member_signup.sql), which re-check the caller's
 * role themselves and do the whole transition in one statement. Approval moves
 * status, public_digital_id, group_id and possibly role together — split across
 * separate updates it could leave a row active with no member ID, which
 * profiles_active_needs_digital_id would reject halfway through.
 *
 * requireRole("admin") here is the third layer, after the RPC's own check and
 * guard_profile_privileges() firing on the UPDATE underneath. It exists so an
 * expired session redirects to /login instead of returning a puzzling error.
 *
 * The anon-key client is used deliberately (PLAN.md §8.3): these RPCs read
 * current_app_role() from the caller's JWT, and the service-role client has no
 * JWT — every role check inside them would see null and refuse.
 */

export type SignupActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

const ROLE_VALUES = [
  "member",
  "group_servant",
  "secretary",
  "deacon",
  "admin",
  "super_admin",
] as const satisfies readonly AppRole[]

const approveSchema = z.object({
  id: z.uuid(),
  publicDigitalId: z
    .string()
    .trim()
    .min(1, "Enter the member ID from their physical card.")
    .max(64, "Keep the member ID to 64 characters or fewer.")
    // `%` and `_` would make the lookup's ilike match more than one card, and
    // the value is compared with lower(public_digital_id) elsewhere.
    .regex(/^[A-Za-z0-9-]+$/, "Member IDs are letters, numbers, and dashes."),
  churchId: z
    .string()
    .trim()
    .max(64, "Keep the church ID to 64 characters or fewer.")
    .transform((value) => (value.length === 0 ? null : value))
    .optional(),
  groupId: z.uuid().nullable().optional(),
  role: z.enum(ROLE_VALUES).optional(),
})

export async function approveSignup(
  input: z.input<typeof approveSchema>
): Promise<SignupActionResult> {
  await requireRole("admin")

  const parsed = approveSchema.safeParse(input)

  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Check the details and try again.",
    }
  }

  const { id, publicDigitalId, churchId, groupId, role } = parsed.data

  const supabase = await createClient()

  const { error } = await supabase.rpc("approve_member_signup", {
    p_profile_id: id,
    p_public_digital_id: publicDigitalId,
    p_church_id: churchId ?? null,
    p_group_id: groupId ?? null,
    p_role: role ?? "member",
  })

  if (error) {
    return { ok: false, message: describePostgresError(error) }
  }

  revalidatePath("/admin/signups")
  // They are a real member now, so both screens that list members changed.
  revalidatePath("/admin/members")

  return { ok: true, message: "Approved. They can sign in with their email." }
}

const rejectSchema = z.object({ id: z.uuid() })

export async function rejectSignup(
  input: z.input<typeof rejectSchema>
): Promise<SignupActionResult> {
  await requireRole("admin")

  const parsed = rejectSchema.safeParse(input)

  if (!parsed.success) {
    return { ok: false, message: "That application could not be found." }
  }

  const supabase = await createClient()

  const { error } = await supabase.rpc("reject_member_signup", {
    p_profile_id: parsed.data.id,
  })

  if (error) {
    return { ok: false, message: describePostgresError(error) }
  }

  revalidatePath("/admin/signups")

  return { ok: true, message: "Application rejected." }
}
