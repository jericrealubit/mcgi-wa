"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { describePostgresError } from "@/lib/admin-errors"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { EventRow, EventStatus } from "@/lib/types/database"

/**
 * Event CRUD for /admin/events.
 *
 * Every export here is gated with requireRole("admin") because the RLS policy
 * "admins manage events" only grants write to admin/super_admin. The gate is
 * belt-and-braces: without it a deacon's write would still fail, but it would
 * fail as an opaque 42501 rather than a redirect to /no-access.
 *
 * All queries go through the anon-key client (PLAN.md §8.3), so Postgres — not
 * this file — is the boundary.
 */

/** The form field names, shared by the zod schema and the client form. */
export type EventFormField =
  | "name"
  | "description"
  | "eventDate"
  | "location"
  | "registrationFee"
  | "registrationSlug"

export type EventFormState = {
  status: "idle" | "success" | "error"
  /** Toast copy on success, alert copy on error. */
  message?: string
  fieldErrors?: Partial<Record<EventFormField, string>>
}

export type StatusActionResult =
  | { ok: true; message: string }
  | { ok: false; error: string }

/**
 * Slug shape, mirrored in event-form.tsx for the live preview.
 *
 * It cannot be shared from this module: a "use server" file may only export
 * async functions, and it cannot be shared from the client module either
 * because importing a "use client" export into server code yields a client
 * reference, not the function. The regex below is the authority — the client
 * copy only decides what the preview text looks like.
 */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const SLUG_HELP =
  "Use lowercase letters, numbers and hyphens — like summer-convention-2026."

const DUPLICATE_SLUG = "An event with that link already exists"

/** ISO calendar date, the shape an <input type="date"> submits. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Unicode combining diacritical marks (U+0300–U+036F). */
const COMBINING_MARKS = /[̀-ͯ]/g

function slugify(value: string): string {
  // NFKD splits "é" into "e" + a combining accent so the accent can be dropped
  // and the letter kept; without it the character class below would replace the
  // whole thing with a hyphen.
  return value
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "")
}

/** Optional free text: trimmed, capped, and stored as NULL rather than "". */
function optionalText(max: number, tooLong: string) {
  return z
    .string()
    .trim()
    .max(max, tooLong)
    .transform((value) => (value.length === 0 ? null : value))
}

const eventInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Give the event a name.")
    .max(200, "Keep the name to 200 characters or fewer."),
  description: optionalText(
    2000,
    "Keep the description to 2000 characters or fewer."
  ),
  eventDate: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || ISO_DATE.test(value),
      "Enter the date as YYYY-MM-DD."
    )
    // Date.parse rejects impossible ISO dates such as 2026-02-31, which the
    // regex above happily accepts.
    .refine(
      (value) => value === "" || !Number.isNaN(Date.parse(`${value}T00:00:00Z`)),
      "That date doesn't exist."
    )
    .transform((value) => (value === "" ? null : value)),
  location: optionalText(200, "Keep the location to 200 characters or fewer."),
  registrationFee: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || Number.isFinite(Number(value)),
      "Enter the fee as a number, like 25 or 25.50."
    )
    .transform((value) => (value === "" ? 0 : Number(value)))
    .refine((value) => value >= 0, "The fee can't be negative.")
    .refine((value) => value <= 100000, "That fee looks too large.")
    // numeric(10,2) in Postgres — round here so 25.555 doesn't silently change.
    .transform((value) => Math.round(value * 100) / 100),
  registrationSlug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "The link needs at least 3 characters.")
    .max(120, "Keep the link to 120 characters or fewer.")
    .regex(SLUG_PATTERN, SLUG_HELP),
})

const statusSchema = z.object({
  id: z.uuid("That event id isn't valid."),
  status: z.enum(["draft", "open", "closed"]),
})

const STATUS_COPY: Record<EventStatus, string> = {
  draft: "Event moved back to draft. Its public link no longer works.",
  open: "Registration is open. The QR code now works for everyone.",
  closed: "Registration closed. The public link now shows a not-found page.",
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === "string" ? value : ""
}

function toFieldErrors(
  error: z.ZodError
): Partial<Record<EventFormField, string>> {
  const fieldErrors: Partial<Record<EventFormField, string>> = {}

  for (const issue of error.issues) {
    const key = issue.path[0]
    if (typeof key !== "string") continue
    // First issue per field wins — it's the one closest to what they typed.
    if (key in fieldErrors) continue
    fieldErrors[key as EventFormField] = issue.message
  }

  return fieldErrors
}

/** registration_slug is UNIQUE; PostgREST surfaces the clash as SQLSTATE 23505. */
function isDuplicateSlug(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505"
  )
}

function readForm(formData: FormData) {
  const name = field(formData, "name")
  const typedSlug = field(formData, "registrationSlug").trim()

  return eventInputSchema.safeParse({
    name,
    description: field(formData, "description"),
    eventDate: field(formData, "eventDate"),
    location: field(formData, "location"),
    registrationFee: field(formData, "registrationFee"),
    // Blank means "derive it from the name" — but the derived value still has
    // to pass the same rules, so a name with no usable characters is an error
    // rather than an empty slug.
    registrationSlug: typedSlug === "" ? slugify(name) : typedSlug,
  })
}

function revalidate() {
  revalidatePath("/admin/events")
  revalidatePath("/admin")
}

/** Create a new event. It always starts as a draft — opening it is a separate, deliberate step. */
export async function createEvent(
  _previous: EventFormState,
  formData: FormData
): Promise<EventFormState> {
  const { profile } = await requireRole("admin")

  const parsed = readForm(formData)
  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: toFieldErrors(parsed.error),
    }
  }

  const input = parsed.data
  const supabase = await createClient()

  const { error } = await supabase.from("events").insert({
    name: input.name,
    description: input.description,
    event_date: input.eventDate,
    location: input.location,
    registration_fee: input.registrationFee,
    registration_slug: input.registrationSlug,
    // Trusted from the session, never from the form.
    created_by: profile.id,
  })

  if (error) {
    if (isDuplicateSlug(error)) {
      return {
        status: "error",
        message: DUPLICATE_SLUG,
        fieldErrors: { registrationSlug: DUPLICATE_SLUG },
      }
    }
    return { status: "error", message: describePostgresError(error) }
  }

  revalidate()

  return {
    status: "success",
    message: "Event created as a draft. Open it when you're ready to publish.",
  }
}

/** Update an existing event. Status is deliberately not editable here — see setEventStatus. */
export async function updateEvent(
  _previous: EventFormState,
  formData: FormData
): Promise<EventFormState> {
  await requireRole("admin")

  const id = z.uuid().safeParse(field(formData, "id"))
  if (!id.success) {
    return { status: "error", message: "That event could not be identified." }
  }

  const parsed = readForm(formData)
  if (!parsed.success) {
    return {
      status: "error",
      message: "Check the highlighted fields and try again.",
      fieldErrors: toFieldErrors(parsed.error),
    }
  }

  const input = parsed.data
  const supabase = await createClient()

  // Never trust the hidden id: re-read the row first. RLS decides whether the
  // viewer can see it, and an update against an invisible row would otherwise
  // touch zero rows and report success.
  const { data: existing, error: readError } = await supabase
    .from("events")
    .select("id")
    .eq("id", id.data)
    .maybeSingle<Pick<EventRow, "id">>()

  if (readError) {
    return { status: "error", message: describePostgresError(readError) }
  }
  if (!existing) {
    return { status: "error", message: "That event no longer exists." }
  }

  const { error } = await supabase
    .from("events")
    .update({
      name: input.name,
      description: input.description,
      event_date: input.eventDate,
      location: input.location,
      registration_fee: input.registrationFee,
      registration_slug: input.registrationSlug,
    })
    .eq("id", id.data)

  if (error) {
    if (isDuplicateSlug(error)) {
      return {
        status: "error",
        message: DUPLICATE_SLUG,
        fieldErrors: { registrationSlug: DUPLICATE_SLUG },
      }
    }
    return { status: "error", message: describePostgresError(error) }
  }

  revalidate()

  return { status: "success", message: "Event updated." }
}

/**
 * Move an event between draft / open / closed.
 *
 * This is the switch that turns the printed QR code on and off: the RLS policy
 * "anyone views open events" hides anything that isn't `open` from anon, so
 * /register/<slug> 404s the instant an event leaves that state (PLAN.md §7).
 * The UI confirms open → closed before calling this.
 */
export async function setEventStatus(
  id: string,
  status: EventStatus
): Promise<StatusActionResult> {
  await requireRole("admin")

  const parsed = statusSchema.safeParse({ id, status })
  if (!parsed.success) {
    return { ok: false, error: "That status change isn't valid." }
  }

  const supabase = await createClient()

  const { data: existing, error: readError } = await supabase
    .from("events")
    .select("id, status")
    .eq("id", parsed.data.id)
    .maybeSingle<Pick<EventRow, "id" | "status">>()

  if (readError) {
    return { ok: false, error: describePostgresError(readError) }
  }
  if (!existing) {
    return { ok: false, error: "That event no longer exists." }
  }
  if (existing.status === parsed.data.status) {
    return { ok: true, message: "That event is already in that state." }
  }

  const { error } = await supabase
    .from("events")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.id)

  if (error) {
    return { ok: false, error: describePostgresError(error) }
  }

  revalidate()

  return { ok: true, message: STATUS_COPY[parsed.data.status] }
}
