"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describePostgresError } from "@/lib/admin-errors"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { PaymentStatus, RegistrationRow } from "@/lib/types/database"

/**
 * Payment sign-off actions for /admin/payments.
 *
 * The real enforcement is in Postgres, not here. `registrations_guard_payment`
 * (0001_init.sql, redefined in 0002_privilege_guards.sql) raises
 * `insufficient_role_to_confirm_payment` with SQLSTATE 42501 for anyone below
 * secretary moving a row *into or out of* ('paid', 'waived'). The requireRole()
 * call below and the hidden buttons on the screen are the two softer layers in
 * front of it.
 *
 * The same trigger also OWNS `payment_confirmed_by` and `payment_confirmed_at`:
 * it stamps them from `current_profile_id()` / `now()` on every status change
 * and clears them on the way back out. Nothing here sets those columns —
 * anything we sent would be silently overwritten before the row hit disk, so
 * writing them would be dead code that reads as if it were load-bearing.
 */

export type PaymentActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string }

/** Never trust the id the browser posted back — it addresses someone's money. */
const registrationIdSchema = z.uuid()

type CurrentPayment = Pick<RegistrationRow, "id" | "payment_status">

/** The transition a button is asking for, and the copy that goes with it. */
type Transition = {
  /** Where the row ends up. */
  next: Extract<PaymentStatus, "paid" | "unpaid">
  /** Statuses this transition makes sense from. */
  from: readonly PaymentStatus[]
  /** Already in `next` — someone got there first, or a double-tap landed. */
  already: string
  /** In a status this transition has no business touching (i.e. `waived`). */
  conflict: string
  success: string
}

async function applyTransition(
  registrationId: string,
  transition: Transition
): Promise<PaymentActionResult> {
  const parsed = registrationIdSchema.safeParse(registrationId)

  if (!parsed.success) {
    return { ok: false, message: "That registration could not be found." }
  }

  // Defence in depth. RLS and the trigger are the boundary; this just stops a
  // under-ranked caller from reaching them and turns it into a redirect rather
  // than an error toast.
  await requireRole("secretary")

  // Anon-key client (PLAN.md §8.3): RLS scopes the read and the write to the
  // rows this viewer oversees, so there is deliberately no group filter here.
  const supabase = await createClient()

  // Re-read server-side. The status in the rendered table may be minutes stale
  // — two secretaries working the same queue on their phones is the normal
  // case at an event, not an edge case.
  const { data: current, error: readError } = await supabase
    .from("registrations")
    .select("id, payment_status")
    .eq("id", parsed.data)
    .maybeSingle<CurrentPayment>()

  if (readError) {
    return { ok: false, message: describePostgresError(readError) }
  }

  // Either it is gone, or RLS put it out of this viewer's reach. Both read the
  // same from here, and neither should confirm which one it was.
  if (!current) {
    return { ok: false, message: "That registration could not be found." }
  }

  if (current.payment_status === transition.next) {
    return { ok: false, message: transition.already }
  }

  if (!transition.from.includes(current.payment_status)) {
    return { ok: false, message: transition.conflict }
  }

  const { data: updated, error: writeError } = await supabase
    .from("registrations")
    .update({ payment_status: transition.next })
    .eq("id", parsed.data)
    // Optimistic concurrency: only write if the row still holds the status we
    // just decided against. If someone else moved it in between, this matches
    // nothing and we report it instead of overwriting their decision.
    .eq("payment_status", current.payment_status)
    .select("id")
    .maybeSingle<Pick<RegistrationRow, "id">>()

  if (writeError) {
    return { ok: false, message: describePostgresError(writeError) }
  }

  if (!updated) {
    return {
      ok: false,
      message: "Someone else updated this registration first. Refresh to see it.",
    }
  }

  revalidatePath("/admin/payments")
  // The dashboard leads with the pending-verification count, so it goes stale
  // the moment this succeeds.
  revalidatePath("/admin")

  return { ok: true, message: transition.success }
}

/** Cash was received: `pending_verification` (or `unpaid`) → `paid`. */
export async function confirmPayment(
  registrationId: string
): Promise<PaymentActionResult> {
  return applyTransition(registrationId, {
    next: "paid",
    from: ["pending_verification", "unpaid"],
    already: "That payment was already confirmed.",
    conflict: "This fee was waived, so there is no payment to confirm.",
    success: "Payment confirmed.",
  })
}

/** The claim doesn't hold up: `pending_verification` (or `paid`) → `unpaid`. */
export async function rejectPayment(
  registrationId: string
): Promise<PaymentActionResult> {
  return applyTransition(registrationId, {
    next: "unpaid",
    from: ["pending_verification", "paid"],
    already: "That registration is already marked unpaid.",
    conflict: "This fee was waived, so there is no payment to reverse.",
    success: "Marked as unpaid.",
  })
}
