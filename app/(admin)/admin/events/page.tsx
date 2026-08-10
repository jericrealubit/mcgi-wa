import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { EventRow, EventStatus } from "@/lib/types/database"

import { EventFormDialog, EventStatusActions } from "./event-form"
import { EventQrDialog } from "./event-qr"

// Per-viewer read behind a role gate — a cached copy would be one admin's view
// served to whoever asked next.
export const dynamic = "force-dynamic"

export const metadata = { title: "Events" }

/**
 * admin, not group_servant: the RLS policy "admins manage events" grants write
 * to admin/super_admin only, so a lower role would get a page whose every
 * button comes back 42501. Better to redirect than to render a trap.
 */
const MIN_ROLE = "admin" as const

const COLUMN_COUNT = 7

type EventListRow = Pick<
  EventRow,
  | "id"
  | "name"
  | "description"
  | "event_date"
  | "location"
  | "registration_fee"
  | "registration_slug"
  | "status"
> & {
  /** PostgREST returns an embedded aggregate as a one-element array. */
  registrations: { count: number }[] | null
}

const STATUS_VARIANT: Record<EventStatus, "secondary" | "success" | "outline"> =
  {
    draft: "secondary",
    open: "success",
    closed: "outline",
  }

const STATUS_LABEL: Record<EventStatus, string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed",
}

function formatFee(fee: number) {
  return fee > 0
    ? new Intl.NumberFormat("en-AU", {
        style: "currency",
        currency: "AUD",
      }).format(fee)
    : "Free"
}

function formatDate(date: string | null) {
  if (!date) return "—"
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00`))
}

export default async function AdminEventsPage() {
  await requireRole(MIN_ROLE)

  // Anon-key client (PLAN.md §8.3). RLS decides what comes back; there is no
  // hand-written scope filter here on purpose.
  const supabase = await createClient()

  // One query for the whole table. `registrations(count)` is an aggregate
  // computed in Postgres, so it stays exact no matter how many rows exist —
  // pulling event_ids back and tallying them here would silently undercount
  // once PostgREST's row cap kicks in, and a count per event would be an N+1.
  const { data, error } = await supabase
    .from("events")
    .select(
      "id, name, description, event_date, location, registration_fee, registration_slug, status, registrations(count)"
    )
    .order("event_date", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .returns<EventListRow[]>()

  const events = data ?? []

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Events"
        description="Create events, print their QR code, and control whether the public registration page is live."
      >
        <EventFormDialog />
      </PageHeader>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          We couldn&rsquo;t load the events. Refresh to try again.
        </p>
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Event</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Location</TableHead>
                <TableHead className="text-right">Fee</TableHead>
                <TableHead className="text-right">Registered</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-4 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {events.length === 0 ? (
                <DataTableEmpty
                  colSpan={COLUMN_COUNT}
                  title="No events yet"
                  description="Create one, then print its QR code and put it where people arrive. Nothing is public until you open registration."
                >
                  <EventFormDialog triggerLabel="Create the first event" />
                </DataTableEmpty>
              ) : (
                events.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="pl-4">
                      <span className="flex flex-col gap-0.5">
                        <span className="font-medium">{event.name}</span>
                        <span className="text-xs text-muted-foreground">
                          /register/{event.registration_slug}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(event.event_date)}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {event.location ?? "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatFee(event.registration_fee)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {event.registrations?.[0]?.count ?? 0}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[event.status]}>
                        {STATUS_LABEL[event.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex items-center justify-end gap-2">
                        <EventQrDialog
                          slug={event.registration_slug}
                          name={event.name}
                          status={event.status}
                        />
                        <EventFormDialog
                          event={{
                            id: event.id,
                            name: event.name,
                            description: event.description,
                            event_date: event.event_date,
                            location: event.location,
                            registration_fee: event.registration_fee,
                            registration_slug: event.registration_slug,
                          }}
                        />
                        <EventStatusActions
                          eventId={event.id}
                          eventName={event.name}
                          status={event.status}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <p className="text-sm text-muted-foreground text-pretty">
        Only an <span className="font-medium text-foreground">open</span> event
        is visible to the public. A draft or closed event&rsquo;s QR code leads
        to a not-found page, which is what you want between events.
      </p>
    </div>
  )
}
