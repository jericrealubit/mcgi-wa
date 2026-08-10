import Link from "next/link"
import { z } from "zod"

import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { StatCard } from "@/components/admin/stat-card"
import { buttonVariants } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type {
  EventRow,
  PaymentStatus,
  RegistrationDetailsRow,
} from "@/lib/types/database"
import { cn } from "@/lib/utils"

import { PaymentRow } from "./payment-row"

// Per-viewer and per-role: RLS decides which rows come back, so a cached copy
// would hand one secretary another group's queue.
export const dynamic = "force-dynamic"

export const metadata = { title: "Payments" }

/**
 * Ceiling on one screenful of the queue.
 *
 * There is no pagination yet — the pending tab is a working queue that staff
 * drain, so it is short by design. The cap exists so a stray `?status=all` on
 * a large event can't try to render every registration ever made; the UI says
 * so when it bites.
 */
const ROW_LIMIT = 200

const QUEUE_COLUMNS =
  "id, event_id, event_name, public_digital_id, first_name, last_name, group_number, registration_fee, payment_status, created_at"

type PaymentQueueRow = Pick<
  RegistrationDetailsRow,
  | "id"
  | "event_id"
  | "event_name"
  | "public_digital_id"
  | "first_name"
  | "last_name"
  | "group_number"
  | "registration_fee"
  | "payment_status"
  | "created_at"
>

type EventOption = Pick<EventRow, "id" | "name">

type StatusTab = "pending" | "paid" | "unpaid" | "all"

/**
 * `pending` is first and is the default: this screen is a queue, and the
 * other tabs exist so a mistake can be undone, not for browsing.
 */
const STATUS_TABS: readonly {
  value: StatusTab
  label: string
  /** `null` means "no payment_status filter" — the All tab. */
  status: PaymentStatus | null
}[] = [
  { value: "pending", label: "Pending", status: "pending_verification" },
  { value: "paid", label: "Paid", status: "paid" },
  { value: "unpaid", label: "Unpaid", status: "unpaid" },
  { value: "all", label: "All", status: null },
]

const uuidSchema = z.uuid()

const AUD = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
})

/**
 * Perth is pinned rather than left to the runtime: the server renders these
 * strings, the event is in WA, and a server in another zone would otherwise
 * date a 9am registration to the previous day.
 */
const REGISTERED_AT = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Australia/Perth",
})

function firstValue(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw
}

/** Anything unrecognised falls back to the queue rather than erroring. */
function parseStatus(raw: string | string[] | undefined): StatusTab {
  const value = firstValue(raw)
  return STATUS_TABS.find((tab) => tab.value === value)?.value ?? "pending"
}

/**
 * A non-uuid `?event=` is dropped instead of being passed to PostgREST, which
 * would reject the whole query and blank the screen over a typo in the URL.
 */
function parseEventId(raw: string | string[] | undefined): string | null {
  const parsed = uuidSchema.safeParse(firstValue(raw))
  return parsed.success ? parsed.data : null
}

function queueHref(status: StatusTab, eventId: string | null): string {
  const params = new URLSearchParams()

  // `pending` is the default, so leaving it out keeps the shared URL short.
  if (status !== "pending") params.set("status", status)
  if (eventId) params.set("event", eventId)

  const query = params.toString()
  return query ? `/admin/payments?${query}` : "/admin/payments"
}

export default async function PaymentsPage({
  searchParams,
}: PageProps<"/admin/payments">) {
  // Secretary and up — PLAN.md §6. A group servant registers members and checks
  // them in but does not sign off on money. This mirrors can_confirm_payment()
  // in SQL, which is what actually stops them.
  await requireRole("secretary")

  const sp = await searchParams
  const status = parseStatus(sp.status)
  const eventId = parseEventId(sp.event)
  const statusFilter =
    STATUS_TABS.find((tab) => tab.value === status)?.status ?? null

  // Anon-key client (PLAN.md §8.3). registration_details is security_invoker,
  // so a secretary sees their group and a deacon sees the groups they oversee
  // from this same query — no group filter belongs here.
  const supabase = await createClient()

  const queueBase = supabase.from("registration_details").select(QUEUE_COLUMNS)
  const queueByEvent = eventId ? queueBase.eq("event_id", eventId) : queueBase
  const queue = statusFilter
    ? queueByEvent.eq("payment_status", statusFilter)
    : queueByEvent

  const pendingCountBase = supabase
    .from("registrations")
    .select("*", { count: "exact", head: true })
    .eq("payment_status", "pending_verification")

  const [rowsResult, pendingResult, eventsResult] = await Promise.all([
    // Oldest first: it is a queue, first in first served.
    queue
      .order("created_at", { ascending: true })
      .limit(ROW_LIMIT)
      .returns<PaymentQueueRow[]>(),
    eventId ? pendingCountBase.eq("event_id", eventId) : pendingCountBase,
    supabase
      .from("events")
      .select("id, name")
      .order("created_at", { ascending: false })
      .returns<EventOption[]>(),
  ])

  const rows = rowsResult.data ?? []
  const rowsFailed = Boolean(rowsResult.error)
  const truncated = rows.length === ROW_LIMIT

  // A failed count and a genuine zero both arrive as `count: null`, so the
  // error flag is the only way to tell them apart.
  const pendingCount = pendingResult.error ? null : (pendingResult.count ?? 0)

  const events = eventsResult.data ?? []
  const selectedEvent = events.find((event) => event.id === eventId) ?? null

  const filtered = status !== "pending" || eventId !== null

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Payments"
        description="Members who ticked “paid” at registration land here. Confirm the cash was actually received."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Pending verification"
          value={pendingCount}
          hint={
            pendingCount === null
              ? "Couldn't load"
              : selectedEvent
                ? selectedEvent.name
                : "Across every event you can see"
          }
          emphasis
        />
      </div>

      <section className="flex flex-col gap-4">
        {/*
          Links, not client state: the filter lives in the URL so it can be sent
          to another secretary, and the page stays a Server Component. Styled as
          a tab strip, and bled to the screen edge under sm so it reads as
          scrollable on a phone.
        */}
        <nav
          aria-label="Filter by payment status"
          className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0"
        >
          <ul className="inline-flex w-fit items-center gap-1 rounded-lg bg-muted p-[3px]">
            {STATUS_TABS.map((tab) => {
              const active = tab.value === status

              return (
                <li key={tab.value}>
                  <Link
                    href={queueHref(tab.value, eventId)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "inline-flex h-11 items-center justify-center rounded-md px-4 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-8 sm:px-3",
                      active
                        ? "bg-background text-foreground shadow-sm"
                        : "text-foreground/60 hover:text-foreground"
                    )}
                  >
                    {tab.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        {/*
          A plain GET form. It needs no JavaScript, a native <select> is the
          best event picker a phone has, and the result is a shareable URL —
          the same reason the tabs above are links.
        */}
        <form
          method="get"
          className="flex flex-wrap items-end gap-2"
          aria-label="Filter by event"
        >
          <input type="hidden" name="status" value={status} />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="event-filter" className="text-sm font-medium">
              Event
            </label>
            <select
              id="event-filter"
              name="event"
              defaultValue={eventId ?? ""}
              className="h-11 w-full min-w-56 rounded-lg border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9 dark:bg-input/30"
            >
              <option value="">All events</option>
              {events.map((event) => (
                <option key={event.id} value={event.id}>
                  {event.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-11 px-4 sm:h-9"
            )}
          >
            Apply
          </button>

          {filtered ? (
            <Link
              href="/admin/payments"
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "h-11 px-4 sm:h-9"
              )}
            >
              Clear filters
            </Link>
          ) : null}
        </form>

        {rowsFailed ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            We couldn&rsquo;t load the payments queue. Refresh to try again.
          </p>
        ) : (
          // Table renders its own overflow-x-auto container, so wide rows scroll
          // inside the card instead of pushing the page sideways.
          <div className="rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead className="text-right">Fee</TableHead>
                  <TableHead>Registered</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <DataTableEmpty
                    colSpan={7}
                    title={
                      filtered
                        ? "Nothing matches these filters"
                        : "Nothing waiting on you"
                    }
                    description={
                      filtered
                        ? "Try another status tab, or clear the event filter."
                        : "When a member ticks “paid” at registration, their payment appears here for a secretary to confirm."
                    }
                  >
                    {filtered ? (
                      <Link
                        href="/admin/payments"
                        className={cn(buttonVariants({ variant: "outline" }))}
                      >
                        Clear filters
                      </Link>
                    ) : null}
                  </DataTableEmpty>
                ) : (
                  rows.map((row) => (
                    <PaymentRow
                      key={row.id}
                      registrationId={row.id}
                      memberName={`${row.first_name} ${row.last_name}`}
                      publicDigitalId={row.public_digital_id}
                      groupNumber={row.group_number}
                      eventName={row.event_name}
                      fee={AUD.format(row.registration_fee)}
                      registeredAt={REGISTERED_AT.format(
                        new Date(row.created_at)
                      )}
                      registeredAtIso={row.created_at}
                      paymentStatus={row.payment_status}
                    />
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}

        {truncated ? (
          <p className="text-sm text-muted-foreground">
            Showing the {ROW_LIMIT} oldest. Filter by event or status to narrow
            it down.
          </p>
        ) : null}
      </section>
    </div>
  )
}
