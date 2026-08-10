import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

import type { PaymentStatus, RegistrationMethod } from "@/lib/types/database"

/**
 * The one place the /admin/registrations filter set is defined.
 *
 * The screen and its CSV export both live off this module so "export" always
 * means "what is on screen". Writing the `.eq()` chain twice is how the two
 * quietly drift apart and a staff member downloads a different set of rows
 * than the one they were looking at.
 *
 * It lives beside page.tsx rather than being exported from it because Next
 * rejects unrecognised named exports from a page file.
 */

/** Rows per page. Big enough that a group rarely paginates, small enough to render fast on a phone. */
export const PAGE_SIZE = 50

/**
 * Ceiling on a single export. An unbounded `.range()` on a multi-event query
 * is an easy way to time a serverless function out; 5,000 rows covers every
 * realistic MCGI WA event with room to spare.
 */
export const EXPORT_MAX_ROWS = 5000

/** Longest `q` we will build an ilike pattern from. */
const SEARCH_MAX_LENGTH = 40

/** Highest `?page=` we will honour — beyond this it is a crawler, not a person. */
const MAX_PAGE = 1000

/**
 * Every column of public.registration_details, named explicitly so a later
 * column added to the view does not silently start flowing into the UI or a
 * download.
 */
const VIEW_COLUMNS = [
  "id",
  "event_id",
  "event_name",
  "user_id",
  "public_digital_id",
  "first_name",
  "last_name",
  "mobile_number",
  "group_number",
  "registration_fee",
  "payment_status",
  "registration_method",
  "checked_in",
  "created_at",
].join(", ")

const PAYMENT_STATUSES = [
  "unpaid",
  "pending_verification",
  "paid",
  "waived",
] as const satisfies readonly PaymentStatus[]

/** Column headings and CSV cells agree because both read these. */
export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  unpaid: "Unpaid",
  pending_verification: "Pending verification",
  paid: "Paid",
  waived: "Waived",
}

export const METHOD_LABELS: Record<RegistrationMethod, string> = {
  self_scan: "Self — scanned",
  self_manual: "Self — typed ID",
  staff_scan: "Staff scanned",
}

/**
 * Group numbers are short human codes ("21", "WA-03"), never free text. The
 * allow-list keeps a crafted `?group=` out of the PostgREST filter grammar.
 */
const GROUP_PATTERN = /^[A-Za-z0-9 ._-]+$/

/**
 * Everything PostgREST would read as syntax inside an `or(...)` list — most
 * importantly `,` and `)`, which end a filter and the group respectively — plus
 * the `%` and `_` LIKE wildcards. Anything outside this set is dropped, so a
 * search box can never widen its own query. See PostgREST's reserved
 * characters: this is a strict allow-list precisely so we don't have to track
 * that list.
 */
const SEARCH_DISALLOWED = /[^A-Za-z0-9 .'-]/g

export type RegistrationFilterState = {
  /** events.id, or null for "all events". */
  event: string | null
  payment: PaymentStatus | null
  /** groups.group_number, not groups.id — that is what the view exposes. */
  group: string | null
  /** Already sanitised; safe to interpolate into an ilike pattern. */
  q: string
  /** 1-based. */
  page: number
}

type RawSearchParams = Record<string, string | string[] | undefined>

/** `?a=1&a=2` arrives as an array; the filters are single-valued, so take the first. */
function firstValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

/**
 * Validate one param, or fall back to null.
 *
 * Returning null rather than throwing is the point: an unrecognised
 * `?payment=lol` must be *ignored*, because handing it to PostgREST as an enum
 * literal makes the whole page 400 on a URL anybody can type.
 */
function parseParam<Schema extends z.ZodType>(
  schema: Schema,
  value: string | null
): z.infer<Schema> | null {
  if (value === null) return null
  const result = schema.safeParse(value)
  return result.success ? result.data : null
}

function sanitizeSearch(value: string): string {
  return value.replace(SEARCH_DISALLOWED, "").trim().slice(0, SEARCH_MAX_LENGTH)
}

const pageSchema = z
  .string()
  .regex(/^\d{1,4}$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(MAX_PAGE))

const groupSchema = z.string().trim().min(1).max(32).regex(GROUP_PATTERN)

/** Turn raw searchParams — from a page or from a Route Handler's URL — into trusted filters. */
export function parseFilters(raw: RawSearchParams): RegistrationFilterState {
  const rawSearch = parseParam(z.string().max(200), firstValue(raw.q)) ?? ""

  return {
    event: parseParam(z.uuid(), firstValue(raw.event)),
    payment: parseParam(z.enum(PAYMENT_STATUSES), firstValue(raw.payment)),
    group: parseParam(groupSchema, firstValue(raw.group)),
    q: sanitizeSearch(rawSearch),
    page: parseParam(pageSchema, firstValue(raw.page)) ?? 1,
  }
}

export function hasActiveFilters(filters: RegistrationFilterState): boolean {
  return Boolean(filters.event || filters.payment || filters.group || filters.q)
}

/** Rebuild the querystring, optionally on a different page. Used for pagination links and the export href. */
export function filtersToQueryString(
  filters: RegistrationFilterState,
  page: number = filters.page
): string {
  const params = new URLSearchParams()

  if (filters.event) params.set("event", filters.event)
  if (filters.payment) params.set("payment", filters.payment)
  if (filters.group) params.set("group", filters.group)
  if (filters.q) params.set("q", filters.q)
  // Page 1 is the default; leaving it out keeps a shared link tidy.
  if (page > 1) params.set("page", String(page))

  const queryString = params.toString()
  return queryString ? `?${queryString}` : ""
}

/**
 * The filtered, ordered `registration_details` query — without `.range()`, so
 * the caller decides between one page and one export.
 *
 * `supabase` must be the anon-key server client. There is no group predicate
 * here on purpose: RLS on the underlying tables already restricts a group
 * servant to their own group, and the view is `security_invoker = true` so it
 * inherits that. Adding a second filter here would duplicate the policy and
 * disagree with it the moment the policy changes.
 */
export function registrationsQuery(
  supabase: SupabaseClient,
  filters: RegistrationFilterState,
  options: { count?: boolean } = {}
) {
  let query = supabase
    .from("registration_details")
    .select(VIEW_COLUMNS, options.count ? { count: "exact" } : {})

  if (filters.event) query = query.eq("event_id", filters.event)
  if (filters.payment) query = query.eq("payment_status", filters.payment)
  if (filters.group) query = query.eq("group_number", filters.group)

  if (filters.q) {
    // filters.q is sanitised in parseFilters; nothing here can escape the
    // `or(...)` list. Do not call this with an unsanitised string.
    const pattern = `%${filters.q}%`
    query = query.or(
      `first_name.ilike.${pattern},last_name.ilike.${pattern},public_digital_id.ilike.${pattern}`
    )
  }

  // `id` breaks ties on created_at. Without it, two registrations saved in the
  // same millisecond can swap places between page 1 and page 2 and one of them
  // is never shown.
  return query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
}
