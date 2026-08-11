"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describePostgresError } from "@/lib/admin-errors"
import { requireStaff } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { EventRow, ProfileRow, RegistrationRow } from "@/lib/types/database"

/**
 * Door check-in for /admin/check-in (PLAN.md §8.3).
 *
 * This runs in a queue, on a phone, on venue wifi, so every branch has to end
 * in a sentence a person can act on. Four outcomes are genuinely different to
 * the person holding the phone, so the result is a discriminated union rather
 * than a boolean:
 *
 *   checked_in                 — normal case, they were on the list
 *   registered_and_checked_in  — walk-up, we created the registration
 *   already                    — scanned twice, which is routine in a queue
 *   not_found / error          — nothing happened, say why
 *
 * RLS does the scoping. `profiles` select is filtered by "staff reads scoped
 * profiles", so a member outside the viewer's groups simply returns no row and
 * is reported as not_found — deliberately indistinguishable from a bad ID, and
 * deliberately not filtered by group_id here.
 */

export type CheckInResult =
  | { status: "checked_in"; name: string; at: string }
  | { status: "registered_and_checked_in"; name: string; at: string }
  /** `at` is the FIRST arrival time, which is the one that counts. */
  | { status: "already"; name: string; at: string | null }
  | { status: "not_found" }
  | { status: "error"; message: string }

/**
 * Same character class as parseScannedId() in lib/mobile.ts, on purpose.
 *
 * It also means the value can never contain `%` or `_`, which is what makes
 * the `.ilike()` below a plain case-insensitive equality test rather than a
 * pattern the caller controls.
 */
const checkInSchema = z.object({
  eventId: z.uuid(),
  publicDigitalId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{4,32}$/),
})

export type CheckInInput = z.input<typeof checkInSchema>

type MemberRow = Pick<ProfileRow, "id" | "first_name" | "last_name">

type ExistingRegistration = Pick<
  RegistrationRow,
  "id" | "checked_in" | "checked_in_at"
>

type EventFee = Pick<EventRow, "id" | "registration_fee">

/** Anything Supabase hands back that might carry a PostgREST error code. */
function errorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const { code } = error as { code?: unknown }
    return typeof code === "string" ? code : ""
  }
  return ""
}

/**
 * Check in a member who already has a registration for this event.
 *
 * Returns `null` — and only `null` — when there is no registration row, which
 * is the caller's signal to create one. Every other outcome is a final result.
 */
async function checkInExisting(
  supabase: Awaited<ReturnType<typeof createClient>>,
  eventId: string,
  memberId: string,
  name: string
): Promise<CheckInResult | null> {
  const { data: existing, error } = await supabase
    .from("registrations")
    .select("id, checked_in, checked_in_at")
    .eq("event_id", eventId)
    .eq("user_id", memberId)
    .maybeSingle<ExistingRegistration>()

  if (error) return { status: "error", message: describePostgresError(error) }
  if (!existing) return null

  if (existing.checked_in) {
    return { status: "already", name, at: existing.checked_in_at }
  }

  const at = new Date().toISOString()

  const { data: updated, error: writeError } = await supabase
    .from("registrations")
    .update({ checked_in: true, checked_in_at: at })
    .eq("id", existing.id)
    // The first scan is the real arrival time. This guard is what stops a
    // second person on a second phone from overwriting it a moment later —
    // two staff working the same door is the normal case, not an edge case.
    .eq("checked_in", false)
    .select("id")
    .maybeSingle<Pick<RegistrationRow, "id">>()

  if (writeError) {
    return { status: "error", message: describePostgresError(writeError) }
  }

  if (!updated) {
    // Someone else got there between the read and the write. Re-read so the
    // screen shows their arrival time rather than a bare "already".
    const { data: winner } = await supabase
      .from("registrations")
      .select("id, checked_in, checked_in_at")
      .eq("id", existing.id)
      .maybeSingle<ExistingRegistration>()

    return { status: "already", name, at: winner?.checked_in_at ?? null }
  }

  return { status: "checked_in", name, at }
}

/**
 * Scan or type a member ID at the door and mark them present.
 *
 * Never throws: the caller is a scanner loop, and an unhandled rejection there
 * would take the camera down mid-queue.
 */
export async function checkIn(input: CheckInInput): Promise<CheckInResult> {
  const parsed = checkInSchema.safeParse(input)

  if (!parsed.success) {
    return { status: "not_found" }
  }

  const { eventId, publicDigitalId } = parsed.data

  // Defence in depth in front of RLS — and it means an expired session
  // redirects to /login instead of returning a puzzling error at the door.
  const { profile } = await requireStaff()

  // Anon-key client (PLAN.md §8.3): RLS scopes both the lookup and the write
  // to the groups this staff member oversees, so there is no group filter here.
  const supabase = await createClient()

  const { data: member, error: memberError } = await supabase
    .from("profiles")
    .select("id, first_name, last_name")
    // Only real members can be checked in. A pending /signup applicant has a
    // null public_digital_id and so could never match the filter below anyway,
    // but stating it keeps this agreeing with the status filter the two
    // anonymous registration RPCs got in 0003.
    .eq("status", "active")
    // Case-insensitive equality, matching the lower(public_digital_id) unique
    // index. Safe as a LIKE because the schema above rules out % and _.
    .ilike("public_digital_id", publicDigitalId)
    .maybeSingle<MemberRow>()

  if (memberError) {
    return { status: "error", message: describePostgresError(memberError) }
  }

  // No row means either "no such ID" or "outside your groups". The screen says
  // both, because telling the two apart would leak who exists in other groups.
  if (!member) return { status: "not_found" }

  const name = `${member.first_name} ${member.last_name}`

  const existingResult = await checkInExisting(
    supabase,
    eventId,
    member.id,
    name
  )

  if (existingResult) {
    if (existingResult.status !== "error") {
      revalidatePath("/admin/check-in")
      revalidatePath("/admin")
    }
    return existingResult
  }

  // Walk-up. At a door this is ordinary, not an exception, so it registers
  // them and checks them in in one pass rather than sending staff elsewhere.
  const { data: event, error: eventError } = await supabase
    .from("events")
    .select("id, registration_fee")
    .eq("id", eventId)
    .maybeSingle<EventFee>()

  if (eventError) {
    return { status: "error", message: describePostgresError(eventError) }
  }

  if (!event) {
    return { status: "error", message: "That event could not be found." }
  }

  const at = new Date().toISOString()

  const { error: insertError } = await supabase.from("registrations").insert({
    event_id: eventId,
    user_id: member.id,
    // Copied from the event, same as every other registration path, so a later
    // fee change doesn't apply retroactively to people already through the door.
    registration_fee: event.registration_fee,
    // Never anything else. A group servant cannot confirm money (PLAN.md §6)
    // and registrations_guard_payment would reject 'paid' outright.
    payment_status: "unpaid",
    registration_method: "staff_scan",
    registered_by: profile.id,
    checked_in: true,
    checked_in_at: at,
  })

  if (insertError) {
    // 23505 is the (event_id, user_id) unique index: someone registered them
    // in the seconds since the read above. Fall back to the check-in path
    // rather than telling staff "that already exists" and stalling the queue.
    if (errorCode(insertError) === "23505") {
      const retry = await checkInExisting(supabase, eventId, member.id, name)

      if (retry && retry.status !== "error") {
        revalidatePath("/admin/check-in")
        revalidatePath("/admin")
        return retry
      }

      if (retry) return retry
    }

    return { status: "error", message: describePostgresError(insertError) }
  }

  revalidatePath("/admin/check-in")
  // The dashboard leads with a checked-in count, which just went stale.
  revalidatePath("/admin")

  return { status: "registered_and_checked_in", name, at }
}
