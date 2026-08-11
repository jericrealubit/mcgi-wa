import Link from "next/link"
import { ArrowRight, CalendarPlus } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { requireRole } from "@/lib/auth"
import { getOpenEvents } from "@/lib/events"
import { formatEventDateShort, formatFee } from "@/lib/format"
import { createClient } from "@/lib/supabase/server"
import type { EventRow, PaymentStatus, RegistrationRow } from "@/lib/types/database"

// Per-member data — a cached copy would show one person another person's
// registrations. Same reasoning as every screen under /admin.
export const dynamic = "force-dynamic"

export const metadata = { title: "My account" }

const PAYMENT_BADGE: Record<
  PaymentStatus,
  { label: string; variant: "success" | "warning" | "secondary" }
> = {
  paid: { label: "Paid", variant: "success" },
  pending_verification: { label: "Payment pending", variant: "warning" },
  unpaid: { label: "Pay later", variant: "secondary" },
  waived: { label: "Fee waived", variant: "success" },
}

/** The embedded to-one event, through registrations.event_id. */
type RegistrationEvent = Pick<
  EventRow,
  "id" | "name" | "event_date" | "location" | "registration_slug"
>

type MyRegistration = Pick<
  RegistrationRow,
  "id" | "payment_status" | "checked_in" | "registration_fee" | "created_at"
> & {
  events: RegistrationEvent | null
}

const REGISTRATION_COLUMNS =
  "id, payment_status, checked_in, registration_fee, created_at, events(id, name, event_date, location, registration_slug)"

export default async function DashboardPage() {
  const { profile } = await requireRole("member")

  const supabase = await createClient()

  const [registrationsResult, eventsResult] = await Promise.all([
    supabase
      .from("registrations")
      .select(REGISTRATION_COLUMNS)
      // Unlike the admin screens, this filter is load-bearing and must NOT be
      // removed as "RLS already does it". Policies are OR'd: a signed-in group
      // servant satisfies "staff reads scoped registrations" as well as
      // "member reads own registrations", so without this their own dashboard
      // would list their whole group's registrations as if they were theirs.
      .eq("user_id", profile.id)
      .order("created_at", { ascending: false })
      .returns<MyRegistration[]>(),
    getOpenEvents(supabase),
  ])

  const registrations = registrationsResult.data ?? []
  const registrationsFailed = Boolean(registrationsResult.error)

  const openEvents = eventsResult.data ?? []
  const registeredEventIds = new Set(
    registrations.map((row) => row.events?.id).filter(Boolean)
  )
  // Only events they haven't signed up for — the ones above already say so.
  const available = openEvents.filter(
    (event) => !registeredEventIds.has(event.id)
  )

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-medium text-balance">
          Hello, {profile.first_name}
        </h1>
        <p className="text-sm text-muted-foreground">
          Your registrations and what&rsquo;s coming up.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">My registrations</h2>

        {registrationsFailed ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            We couldn&rsquo;t load your registrations. Refresh to try again.
          </p>
        ) : registrations.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
              <CalendarPlus className="size-8 text-muted-foreground" />
              <p className="text-sm font-medium">
                You haven&rsquo;t registered for anything yet
              </p>
              <p className="text-sm text-pretty text-muted-foreground">
                Pick an event below, or scan the QR code at the venue on the day.
              </p>
            </CardContent>
          </Card>
        ) : (
          <ul className="flex flex-col gap-2">
            {registrations.map((row) => {
              const badge = PAYMENT_BADGE[row.payment_status]
              const date = formatEventDateShort(row.events?.event_date ?? null)

              return (
                <li
                  key={row.id}
                  className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">
                        {row.events?.name ?? "Event"}
                      </span>
                      <span className="truncate text-sm text-muted-foreground">
                        {date ?? "Date to be confirmed"}
                        {row.events?.location ? ` · ${row.events.location}` : ""}
                      </span>
                    </span>

                    <span className="text-sm font-medium tabular-nums">
                      {formatFee(row.registration_fee)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                    {row.checked_in ? (
                      <Badge variant="success">Checked in</Badge>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Open for registration</h2>

        {eventsResult.error ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            We couldn&rsquo;t load open events. Refresh to try again.
          </p>
        ) : available.length === 0 ? (
          <p className="rounded-xl border border-dashed px-4 py-6 text-sm text-pretty text-muted-foreground">
            {openEvents.length === 0
              ? "Nothing is open right now. Registration opens closer to each event."
              : "You're registered for everything that's open. Nothing else to do."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {available.map((event) => (
              <li key={event.id}>
                <Link
                  href={`/register/${event.registration_slug}`}
                  className="flex items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3 transition-colors outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium">
                      {event.name}
                    </span>
                    <span className="truncate text-sm text-muted-foreground">
                      {formatEventDateShort(event.event_date) ??
                        "Date to be confirmed"}
                      {event.location ? ` · ${event.location}` : ""} ·{" "}
                      {formatFee(event.registration_fee)}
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
