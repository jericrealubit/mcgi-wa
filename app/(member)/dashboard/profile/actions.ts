"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describePostgresError } from "@/lib/admin-errors"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"

/**
 * A member editing their own contact details.
 *
 * Only four fields are writable, and that list is the point. RLS ("member
 * updates own contact info") lets a signed-in member update *any* column on
 * their own row, so the restriction has to come from somewhere — here, from
 * the schema below, and in the database from guard_profile_privileges(), which
 * refuses role, status, group_id, auth_user_id and public_digital_id
 * regardless of what this action sends.
 *
 * Email is deliberately NOT editable. link_auth_user() binds an auth user to a
 * profile by matching lower(email), so letting a member rewrite it would let
 * them re-point their own sign-in — and, with a colliding address, interfere
 * with someone else's. Changing it is a staff act on /admin/members.
 *
 * `mobile_normalized` is never written: the profiles_normalize_mobile trigger
 * derives it, and a value written from here would drift from the SQL
 * normaliser the moment the two disagree.
 */

export type ProfileActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

/** Optional free text: trimmed, capped, stored as NULL rather than "". */
function optionalText(max: number, tooLong: string) {
  return z
    .string()
    .trim()
    .max(max, tooLong)
    .transform((value) => (value.length === 0 ? null : value))
}

const updateSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "A first name is required.")
    .max(100, "Keep the first name to 100 characters or fewer."),
  lastName: z
    .string()
    .trim()
    .min(1, "A last name is required.")
    .max(100, "Keep the last name to 100 characters or fewer."),
  mobileNumber: optionalText(
    40,
    "Keep the mobile number to 40 characters or fewer."
  ),
  homeAddress: optionalText(500, "Keep the address to 500 characters or fewer."),
})

export type UpdateMyProfileInput = z.input<typeof updateSchema>

export async function updateMyProfile(
  input: UpdateMyProfileInput
): Promise<ProfileActionResult> {
  // Also gives us the profile id, so the update below targets a row the server
  // resolved from the session rather than an id the browser supplied.
  const { profile } = await requireRole("member")

  if (profile.status !== "active") {
    return {
      ok: false,
      message: "Your application is still being reviewed.",
    }
  }

  const parsed = updateSchema.safeParse(input)

  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Check the details and try again.",
    }
  }

  const { firstName, lastName, mobileNumber, homeAddress } = parsed.data

  const supabase = await createClient()

  const { data: updated, error } = await supabase
    .from("profiles")
    .update({
      first_name: firstName,
      last_name: lastName,
      mobile_number: mobileNumber,
      home_address: homeAddress,
    })
    .eq("id", profile.id)
    .select("id")
    .maybeSingle<{ id: string }>()

  if (error) {
    // mobile_normalized is UNIQUE, so another member already having this
    // number is the one failure a member can cause by hand.
    if ((error as { code?: string }).code === "23505") {
      return {
        ok: false,
        message:
          "That mobile number is already on another member's record. Check it, or ask a group servant.",
      }
    }

    return { ok: false, message: describePostgresError(error) }
  }

  // An UPDATE whose USING clause fails matches nothing instead of erroring.
  if (!updated) {
    return { ok: false, message: "We couldn't save that. Try again." }
  }

  revalidatePath("/dashboard/profile")
  revalidatePath("/dashboard")

  return { ok: true, message: "Your details are saved." }
}
