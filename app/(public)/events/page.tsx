import { EventListItem } from "@/components/site/event-list-item"
import { Eyebrow } from "@/components/site/eyebrow"
import { getOpenEvents } from "@/lib/events"
import { createClient } from "@/lib/supabase/server"

export const dynamic = "force-dynamic"

export const metadata = { title: "Events" }

export default async function EventsPage() {
  const supabase = await createClient()
  const { data, error } = await getOpenEvents(supabase)

  const events = data ?? []

  return (
    <main id="content" tabIndex={-1} className="flex-1 px-4 py-10 sm:py-14">
      {/* Same column as the home page — at 3xl the fee drifted so far from the
       * event name that a single row read as two unrelated things. */}
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
        <header className="flex flex-col gap-3 px-3">
          <Eyebrow className="text-muted-foreground">Open for registration</Eyebrow>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-wa-ink">
            Events
          </h1>
        </header>

        {error ? (
          <p className="rounded-lg border border-border bg-muted/40 p-6 text-sm text-muted-foreground">
            We couldn&rsquo;t load events just now. Refresh the page, or ask a
            group servant to check for you.
          </p>
        ) : events.length > 0 ? (
          <ul className="flex flex-col">
            {events.map((event) => (
              <EventListItem key={event.id} event={event} />
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed border-border p-8 text-sm text-pretty text-muted-foreground">
            No events are open right now. Registration opens closer to each
            event — check back soon, or ask your group servant what&rsquo;s
            coming up.
          </p>
        )}
      </div>
    </main>
  )
}
