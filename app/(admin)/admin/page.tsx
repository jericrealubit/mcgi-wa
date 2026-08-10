import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { StatCard } from "@/components/admin/stat-card"
import { requireStaff } from "@/lib/auth"
import { canConfirmPayment } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { EventRow } from "@/lib/types/database"

// Same reason as the public registration page: these reads are per-user and
// per-role, so a cached copy would show one person another person's numbers.
export const dynamic = "force-dynamic"

export const metadata = { title: "Dashboard" }

type OpenEvent = Pick<EventRow, "id" | "name" | "event_date" | "location">

type Count = {
  value: number
  /** True when the query failed — render a note, never a number. */
  failed: boolean
}

/**
 * Supabase returns `count: null` on error as well as for an empty head query,
 * so the error flag is the only way to tell "zero" from "didn't load".
 */
function toCount(result: { count: number | null; error: unknown }): Count {
  if (result.error) return { value: 0, failed: true }
  return { value: result.count ?? 0, failed: false }
}

function formatDate(date: string | null) {
  if (!date) return "Date to be confirmed"
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00`))
}

export default async function AdminDashboardPage() {
  // Re-gated here as well as in the layout: the layout is chrome, and a screen
  // that reads data states its own requirement rather than inheriting one.
  const { profile } = await requireStaff()

  // Anon-key client on purpose (PLAN.md §8.3). RLS scopes every count to the
  // viewer, so a group servant sees their group's numbers and an admin sees all
  // of them — from the exact same query, with no `where` clause here. Using
  // lib/supabase/admin.ts would silently show everyone the org-wide totals.
  const supabase = await createClient()

  const [
    totalResult,
    pendingResult,
    checkedInResult,
    openEventsResult,
    eventsResult,
  ] = await Promise.all([
    supabase.from("registrations").select("*", { count: "exact", head: true }),
    supabase
      .from("registrations")
      .select("*", { count: "exact", head: true })
      .eq("payment_status", "pending_verification"),
    supabase
      .from("registrations")
      .select("*", { count: "exact", head: true })
      .eq("checked_in", true),
    supabase
      .from("events")
      .select("*", { count: "exact", head: true })
      .eq("status", "open"),
    supabase
      .from("events")
      .select("id, name, event_date, location")
      .eq("status", "open")
      .order("event_date", { ascending: true })
      .returns<OpenEvent[]>(),
  ])

  const total = toCount(totalResult)
  const pending = toCount(pendingResult)
  const checkedIn = toCount(checkedInResult)
  const openEvents = toCount(openEventsResult)

  const events = eventsResult.data ?? []
  const eventsFailed = Boolean(eventsResult.error)

  // Only link the pending tile when there is something to act on and the viewer
  // is actually allowed to act on it — secretary and up (mirrors the SQL guard).
  const pendingHref =
    !pending.failed && pending.value > 0 && canConfirmPayment(profile.role)
      ? "/admin/payments"
      : undefined

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Dashboard"
        description="Registration numbers for the events and groups you can see."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total registrations"
          value={total.failed ? null : total.value}
          hint={total.failed ? "Couldn't load" : undefined}
        />
        <StatCard
          label="Pending payment verification"
          value={pending.failed ? null : pending.value}
          hint={
            pending.failed
              ? "Couldn't load"
              : pendingHref
                ? "Review payments"
                : undefined
          }
          href={pendingHref}
          emphasis
        />
        <StatCard
          label="Checked in"
          value={checkedIn.failed ? null : checkedIn.value}
          hint={checkedIn.failed ? "Couldn't load" : undefined}
        />
        <StatCard
          label="Open events"
          value={openEvents.failed ? null : openEvents.value}
          hint={openEvents.failed ? "Couldn't load" : undefined}
        />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Open events</h2>

        {eventsFailed ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            We couldn&rsquo;t load the open events. Refresh to try again.
          </p>
        ) : events.length === 0 ? (
          <DataTableEmpty
            title="No open events"
            description="Events appear here once one is set to open. Until then there is nothing to register for."
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {events.map((event) => (
              <li key={event.id}>
                <Link
                  href={`/admin/registrations?event=${event.id}`}
                  className="flex items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3 transition-colors outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium">
                      {event.name}
                    </span>
                    <span className="truncate text-sm text-muted-foreground">
                      {formatDate(event.event_date)}
                      {event.location ? ` · ${event.location}` : ""}
                    </span>
                  </span>
                  <ArrowRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
