import Link from "next/link"
import { Download } from "lucide-react"

import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { describePostgresError } from "@/lib/admin-errors"
import { requireStaff } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type {
  EventRow,
  GroupRow,
  PaymentStatus,
  RegistrationDetailsRow,
} from "@/lib/types/database"

import { RegistrationFilters, type FilterOption } from "./filters"
import {
  METHOD_LABELS,
  PAGE_SIZE,
  PAYMENT_LABELS,
  filtersToQueryString,
  hasActiveFilters,
  parseFilters,
  registrationsQuery,
} from "./query"

// Per-viewer data behind RLS. A cached copy would show one group servant
// another group's registrations.
export const dynamic = "force-dynamic"

export const metadata = { title: "Registrations" }

const COLUMN_COUNT = 8

/** PostgREST's "requested range not satisfiable" — a `?page=` past the end, not a fault. */
const RANGE_ERROR_CODE = "PGRST103"

type EventOption = Pick<EventRow, "id" | "name">
type GroupOption = Pick<GroupRow, "group_number" | "group_name">

/** Shared across the app per shared-constraints — keep in step with the payments screen. */
const PAYMENT_VARIANTS: Record<
  PaymentStatus,
  "secondary" | "warning" | "success" | "outline"
> = {
  unpaid: "secondary",
  pending_verification: "warning",
  paid: "success",
  waived: "outline",
}

// Pinned to Perth: the server's timezone is an implementation detail, and a
// registration timestamp that shifts when the app is redeployed to another
// region is worse than useless for reconciling a door list.
const REGISTERED_AT = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Australia/Perth",
})

function formatRegisteredAt(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "—" : REGISTERED_AT.format(date)
}

function fullName(row: RegistrationDetailsRow) {
  return [row.first_name, row.last_name].filter(Boolean).join(" ").trim() || "—"
}

export default async function RegistrationsPage({
  searchParams,
}: PageProps<"/admin/registrations">) {
  // Re-gated here as well as in the layout: a screen that reads data states
  // its own requirement rather than inheriting one.
  const { profile } = await requireStaff()

  const filters = parseFilters(await searchParams)

  // Anon key on purpose (PLAN.md §8.3). RLS decides which registrations,
  // events, and groups this viewer can see — there is no group predicate in
  // any of these queries.
  const supabase = await createClient()

  const from = (filters.page - 1) * PAGE_SIZE

  const [rowsResult, eventsResult, groupsResult] = await Promise.all([
    registrationsQuery(supabase, filters, { count: true })
      .range(from, from + PAGE_SIZE - 1)
      .returns<RegistrationDetailsRow[]>(),
    supabase
      .from("events")
      .select("id, name")
      .order("event_date", { ascending: false })
      .returns<EventOption[]>(),
    supabase
      .from("groups")
      .select("group_number, group_name")
      .order("group_number", { ascending: true })
      .returns<GroupOption[]>(),
  ])

  const rows = rowsResult.data ?? []
  const total = rowsResult.count ?? 0

  // A page number past the end is a bad URL, not a failure worth an alert —
  // it falls through to the empty state below.
  const outOfRange = rowsResult.error?.code === RANGE_ERROR_CODE
  const loadError =
    rowsResult.error && !outOfRange
      ? describePostgresError(rowsResult.error)
      : null

  const eventOptions: FilterOption[] = (eventsResult.data ?? []).map(
    (event) => ({ value: event.id, label: event.name })
  )
  const groupOptions: FilterOption[] = (groupsResult.data ?? []).map(
    (group) => ({
      value: group.group_number,
      label: `${group.group_number} — ${group.group_name}`,
    })
  )

  const filtered = hasActiveFilters(filters)
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const rangeStart = rows.length === 0 ? 0 : from + 1
  const rangeEnd = from + rows.length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Registrations"
        description={
          profile.role === "group_servant"
            ? "Everyone registered in your group. Filter by event or payment, then export what you can see."
            : "Every registration you have access to. Filter by event, payment, or group, then export what you can see."
        }
      >
        {/*
          A plain anchor, not <Link>: the target is a Route Handler streaming a
          file, so it must be a real browser navigation for Content-Disposition
          to trigger the download rather than a client-side route transition.
        */}
        <Button
          variant="outline"
          className="min-h-11 px-4"
          render={
            <a
              href={`/admin/registrations/export${filtersToQueryString(filters, 1)}`}
              rel="nofollow"
            />
          }
        >
          <Download aria-hidden="true" />
          Export CSV
        </Button>
      </PageHeader>

      <RegistrationFilters events={eventOptions} groups={groupOptions} />

      {loadError ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {loadError}
        </p>
      ) : null}

      {/* Table already wraps itself in an overflow-x-auto container, so the
          columns scroll on a phone instead of the whole page. */}
      <div className="rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Member ID</TableHead>
              <TableHead>Group</TableHead>
              <TableHead>Event</TableHead>
              <TableHead>Payment</TableHead>
              <TableHead>Checked in</TableHead>
              <TableHead>Method</TableHead>
              <TableHead>Registered</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <DataTableEmpty
                colSpan={COLUMN_COUNT}
                title={
                  filtered || outOfRange
                    ? "No registrations match"
                    : "No registrations yet"
                }
                description={
                  filtered || outOfRange
                    ? "Nothing here for the filters you picked. Widen them, or clear them and start again."
                    : "Registrations appear here as soon as members sign up for an open event."
                }
              >
                {filtered || outOfRange ? (
                  <Button
                    variant="outline"
                    className="min-h-11 px-4"
                    render={<Link href="/admin/registrations" />}
                  >
                    Clear filters
                  </Button>
                ) : null}
              </DataTableEmpty>
            ) : (
              rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">{fullName(row)}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {row.public_digital_id}
                  </TableCell>
                  <TableCell>{row.group_number ?? "—"}</TableCell>
                  <TableCell className="max-w-[16rem] truncate">
                    {row.event_name}
                  </TableCell>
                  <TableCell>
                    <Badge variant={PAYMENT_VARIANTS[row.payment_status]}>
                      {PAYMENT_LABELS[row.payment_status]}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {row.checked_in ? (
                      <Badge variant="success">Yes</Badge>
                    ) : (
                      <Badge variant="secondary">No</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {METHOD_LABELS[row.registration_method]}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatRegisteredAt(row.created_at)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {total > 0 ? (
        <nav
          aria-label="Registrations pagination"
          className="flex flex-col items-center justify-between gap-3 sm:flex-row"
        >
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Showing {rangeStart}&ndash;{rangeEnd} of {total}
          </p>

          {pageCount > 1 ? (
            <div className="flex items-center gap-2">
              {filters.page > 1 ? (
                <Button
                  variant="outline"
                  className="min-h-11 px-4"
                  render={
                    <Link
                      href={`/admin/registrations${filtersToQueryString(filters, filters.page - 1)}`}
                    />
                  }
                >
                  Previous
                </Button>
              ) : (
                <Button variant="outline" className="min-h-11 px-4" disabled>
                  Previous
                </Button>
              )}

              <span className="text-sm text-muted-foreground tabular-nums">
                Page {filters.page} of {pageCount}
              </span>

              {filters.page < pageCount ? (
                <Button
                  variant="outline"
                  className="min-h-11 px-4"
                  render={
                    <Link
                      href={`/admin/registrations${filtersToQueryString(filters, filters.page + 1)}`}
                    />
                  }
                >
                  Next
                </Button>
              ) : (
                <Button variant="outline" className="min-h-11 px-4" disabled>
                  Next
                </Button>
              )}
            </div>
          ) : null}
        </nav>
      ) : null}
    </div>
  )
}
