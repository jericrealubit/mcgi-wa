import Link from "next/link"
import { z } from "zod"

import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { StatCard } from "@/components/admin/stat-card"
import { buttonVariants } from "@/components/ui/button"
import { requireStaff } from "@/lib/auth"
import { isAdmin } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { EventRow } from "@/lib/types/database"
import { cn } from "@/lib/utils"

import { CheckInPanel } from "./check-in-panel"

// Per-viewer: RLS decides which events and counts come back, so a cached copy
// would show one group servant another group's numbers.
export const dynamic = "force-dynamic"

export const metadata = { title: "Check-in" }

type OpenEvent = Pick<EventRow, "id" | "name" | "event_date" | "location">

const uuidSchema = z.uuid()

function formatDate(date: string | null) {
  if (!date) return "Date to be confirmed"
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Australia/Perth",
  }).format(new Date(`${date}T00:00:00`))
}

function firstValue(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw
}

/**
 * A non-uuid `?event=` is dropped rather than handed to PostgREST, which would
 * reject the whole query and blank the screen over a typo in the URL.
 */
function parseEventId(raw: string | string[] | undefined): string | null {
  const parsed = uuidSchema.safeParse(firstValue(raw))
  return parsed.success ? parsed.data : null
}

export default async function CheckInPage({
  searchParams,
}: PageProps<"/admin/check-in">) {
  // Group servant and up — PLAN.md §6. Checking someone in is not a money
  // decision, so this is the whole staff, unlike /admin/payments.
  const { profile } = await requireStaff()

  const sp = await searchParams
  const requestedEventId = parseEventId(sp.event)

  // Anon-key client (PLAN.md §8.3). "anyone views open events" makes this
  // readable, and the counts below are scoped by RLS to the viewer's groups.
  const supabase = await createClient()

  const { data: eventsData, error: eventsError } = await supabase
    .from("events")
    .select("id, name, event_date, location")
    .eq("status", "open")
    .order("event_date", { ascending: true })
    .returns<OpenEvent[]>()

  const events = eventsData ?? []

  // At a real event there is exactly one open event, and making staff pick it
  // from a list of one is a tap they don't have time for.
  const selected =
    events.find((event) => event.id === requestedEventId) ??
    (events.length === 1 ? events[0] : null)

  // Only counted once an event is settled — the queries are per-event and
  // there is nothing meaningful to count before then.
  const [checkedInResult, registeredResult] = selected
    ? await Promise.all([
        supabase
          .from("registrations")
          .select("*", { count: "exact", head: true })
          .eq("event_id", selected.id)
          .eq("checked_in", true),
        supabase
          .from("registrations")
          .select("*", { count: "exact", head: true })
          .eq("event_id", selected.id),
      ])
    : [null, null]

  // `count: null` comes back for a failed query as well as an empty one, so
  // the error flag is the only way to tell "zero" from "didn't load".
  const checkedIn =
    checkedInResult && !checkedInResult.error ? (checkedInResult.count ?? 0) : null
  const registered =
    registeredResult && !registeredResult.error
      ? (registeredResult.count ?? 0)
      : null

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Check-in"
        description="Scan a member’s ID at the door. Anyone who isn’t registered yet is registered and checked in at the same time."
      />

      {eventsError ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          We couldn&rsquo;t load the open events. Refresh to try again.
        </p>
      ) : events.length === 0 ? (
        // No scanner at all: a camera that can't write anywhere is worse than
        // no camera, because staff would scan a queue into nothing.
        <DataTableEmpty
          title="No open events"
          description={
            isAdmin(profile.role)
              ? "Check-in needs an event with status “open”. Open one and the scanner appears here."
              : "Check-in needs an event with status “open”. Ask an admin to open one, then reload this page."
          }
        >
          {isAdmin(profile.role) ? (
            <Link
              href="/admin/events"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              Go to events
            </Link>
          ) : null}
        </DataTableEmpty>
      ) : (
        <>
          {/*
            Only shown when there is a real choice to make. A plain GET form:
            no JavaScript, a native <select> is the best picker a phone has,
            and the result is a URL staff can pin to a home screen.
          */}
          {events.length > 1 ? (
            <form
              method="get"
              className="flex flex-wrap items-end gap-2"
              aria-label="Choose the event to check people in to"
            >
              <div className="flex flex-col gap-1.5">
                <label htmlFor="event-picker" className="text-sm font-medium">
                  Event
                </label>
                <select
                  id="event-picker"
                  name="event"
                  defaultValue={selected?.id ?? ""}
                  className="h-11 w-full min-w-56 rounded-lg border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                >
                  <option value="">Choose an event…</option>
                  {events.map((event) => (
                    <option key={event.id} value={event.id}>
                      {event.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className={cn(buttonVariants({ variant: "outline" }), "h-11 px-4")}
              >
                Switch
              </button>
            </form>
          ) : null}

          {selected ? (
            <>
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground text-pretty">
                  <span className="font-medium text-foreground">
                    {selected.name}
                  </span>{" "}
                  · {formatDate(selected.event_date)}
                  {selected.location ? ` · ${selected.location}` : ""}
                </p>

                <div className="grid gap-4 sm:grid-cols-2">
                  <StatCard
                    label="Checked in"
                    value={checkedIn}
                    hint={
                      checkedIn === null
                        ? "Couldn’t load"
                        : "Everyone through the door so far"
                    }
                    emphasis
                  />
                  <StatCard
                    label="Registered"
                    value={registered}
                    hint={
                      registered === null
                        ? "Couldn’t load"
                        : "Across the groups you can see"
                    }
                  />
                </div>
              </div>

              <CheckInPanel eventId={selected.id} eventName={selected.name} />
            </>
          ) : (
            <DataTableEmpty
              title="Choose an event"
              description="More than one event is open, so pick the one you’re at the door for before you start scanning."
            />
          )}
        </>
      )}
    </div>
  )
}
