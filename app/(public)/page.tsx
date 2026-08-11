import Link from "next/link"

import { EventListItem } from "@/components/site/event-list-item"
import { EventPoster } from "@/components/site/event-poster"
import { Eyebrow } from "@/components/site/eyebrow"
import { getOpenEvents } from "@/lib/events"
import { createClient } from "@/lib/supabase/server"

// Same reasoning as every other data-reading page here: an open event can be
// closed from /admin/events at any moment, and a cached home page would keep
// sending members to a registration page that now 404s.
export const dynamic = "force-dynamic"

export default async function HomePage() {
  const supabase = await createClient()
  const { data, error } = await getOpenEvents(supabase)

  const events = data ?? []
  const [feature, ...rest] = events

  return (
    <main id="content" tabIndex={-1} className="flex-1 px-4 py-10 sm:py-14">
      {/* Narrower than the 3xl chrome: a poster wants a portrait-ish column,
       * and 2xl keeps the headline's measure short enough to stay punchy. */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-12">
        {error ? (
          <p className="rounded-lg border border-border bg-muted/40 p-6 text-sm text-muted-foreground">
            We couldn&rsquo;t load events just now. Refresh the page, or ask a
            group servant to check for you.
          </p>
        ) : feature ? (
          <EventPoster event={feature} />
        ) : (
          // The default state for most of the year, so it gets real copy
          // rather than a shrug — and a way forward.
          <section className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border p-8">
            <Eyebrow className="text-muted-foreground">Nothing on yet</Eyebrow>
            <h1 className="font-display text-2xl font-bold tracking-tight text-wa-ink">
              No events are open right now
            </h1>
            <p className="max-w-prose text-sm text-pretty text-muted-foreground">
              Registration opens closer to each event. Check back soon, or ask
              your group servant what&rsquo;s coming up.
            </p>
          </section>
        )}

        {rest.length > 0 ? (
          <section className="flex flex-col gap-3">
            <Eyebrow className="px-3 text-muted-foreground">Also open</Eyebrow>

            <ul className="flex flex-col">
              {rest.map((event) => (
                <EventListItem key={event.id} event={event} />
              ))}
            </ul>

            <Link
              href="/events"
              className="self-start rounded-sm px-3 text-sm text-wa-sea underline underline-offset-4 hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              All events
            </Link>
          </section>
        ) : null}
      </div>
    </main>
  )
}
