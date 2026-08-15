import { notFound } from "next/navigation"

import { RegistrationForm } from "@/components/registration/registration-form"
import { createClient } from "@/lib/supabase/server"
import type { EventRow } from "@/lib/types/database"

export const dynamic = "force-dynamic"

export async function generateMetadata({ params }: PageProps<"/register/[slug]">) {
  const { slug } = await params
  const supabase = await createClient()

  const { data } = await supabase
    .from("events")
    .select("name")
    .eq("registration_slug", slug)
    .maybeSingle<Pick<EventRow, "name">>()

  return { title: data ? `Register — ${data.name}` : "Register" }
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
  if (!date) return null
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00`))
}

export default async function RegisterPage({
  params,
}: PageProps<"/register/[slug]">) {
  const { slug } = await params
  const supabase = await createClient()

  // Only `open` events are readable by anon (see RLS), so a draft or closed
  // event 404s here rather than leaking its existence.
  const { data: event } = await supabase
    .from("events")
    .select(
      "id, name, description, event_date, location, registration_fee, registration_slug, status"
    )
    .eq("registration_slug", slug)
    .eq("status", "open")
    .maybeSingle<
      Pick<
        EventRow,
        | "id"
        | "name"
        | "description"
        | "event_date"
        | "location"
        | "registration_fee"
        | "registration_slug"
        | "status"
      >
    >()

  if (!event) notFound()

  const eventDate = formatDate(event.event_date)

  return (
    <main id="content" tabIndex={-1} className="flex-1 bg-muted/30 px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2 text-center">
          {/* The "MCGI WA" eyebrow that used to sit here is now the site
            * header's wordmark, a few pixels above — one of them had to go. */}
          <h1 className="font-display text-2xl font-bold tracking-tight text-balance text-wa-ink">
            {event.name}
          </h1>
          {event.description ? (
            <p className="text-sm text-muted-foreground text-pretty">
              {event.description}
            </p>
          ) : null}
          <dl className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {eventDate ? (
              <div className="flex gap-1.5">
                <dt className="sr-only">Date</dt>
                <dd>{eventDate}</dd>
              </div>
            ) : null}
            {event.location ? (
              <div className="flex gap-1.5">
                <dt className="sr-only">Location</dt>
                <dd>{event.location}</dd>
              </div>
            ) : null}
            <div className="flex gap-1.5">
              <dt className="sr-only">Registration fee</dt>
              <dd className="font-medium text-foreground">
                {formatFee(event.registration_fee)}
              </dd>
            </div>
          </dl>
        </header>

        <RegistrationForm eventSlug={event.registration_slug} />
      </div>
    </main>
  )
}
