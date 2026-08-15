import Link from "next/link"
import { ArrowRight } from "lucide-react"

import type { PublicEvent } from "@/lib/events"
import { formatEventDateShort, formatFee } from "@/lib/format"

/**
 * A quiet row for every event that isn't the poster.
 *
 * The whole row is the link rather than a trailing "Register" button: it is a
 * bigger target on a phone, and there is only one thing to do with an event.
 */
export function EventListItem({ event }: { event: PublicEvent }) {
  const date = formatEventDateShort(event.event_date)

  return (
    <li>
      <Link
        href={`/register/${event.registration_slug}`}
        className="group flex items-center gap-4 rounded-lg border border-transparent px-3 py-4 transition-[background-color,border-color,box-shadow] hover:border-border hover:bg-muted/50 hover:shadow-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-pretty">{event.name}</span>
          <span className="text-sm text-muted-foreground">
            {[date ?? "Date to be confirmed", event.location]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>

        <span className="ml-auto flex shrink-0 items-center gap-3 text-sm text-muted-foreground">
          {formatFee(event.registration_fee)}
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0" />
        </span>
      </Link>
    </li>
  )
}
