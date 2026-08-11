import Link from "next/link"

import { Eyebrow } from "@/components/site/eyebrow"
import { EventQrDialog } from "@/components/site/event-qr-dialog"
import { buttonVariants } from "@/components/ui/button"
import type { PublicEvent } from "@/lib/events"
import { formatEventDate, formatFee } from "@/lib/format"
import { cn } from "@/lib/utils"

/**
 * The poster on the noticeboard — the one loud thing on the page.
 *
 * Everything around it stays quiet on purpose: a member arriving at this site
 * almost always wants the event that is on right now, and the page should not
 * make them choose between five equally weighted things to find it.
 */
export function EventPoster({ event }: { event: PublicEvent }) {
  const date = formatEventDate(event.event_date)

  // Location is optional; fee is always shown, because "Free" is information
  // people actively look for.
  const secondary = [event.location, formatFee(event.registration_fee)].filter(
    Boolean
  )

  return (
    <article className="flex flex-col gap-8 rounded-lg border border-wa-sea/15 bg-wa-surf p-7 sm:p-10">
      <Eyebrow live className="text-wa-ink/70">
        On now
      </Eyebrow>

      <div className="flex flex-col gap-4">
        {/*
         * Poster scale. The headline is the loudest thing on the page by a
         * wide margin — at text-3xl it read as a card title competing with
         * the chrome around it rather than as the thing the page is for.
         */}
        <h2 className="font-display text-4xl leading-[1.03] font-extrabold tracking-tight text-balance text-wa-ink sm:text-5xl">
          {event.name}
        </h2>

        {event.description ? (
          <p className="max-w-prose text-base text-pretty text-wa-ink/70">
            {event.description}
          </p>
        ) : null}
      </div>

      {/*
       * The date gets its own line at full weight rather than sitting in a
       * middot-separated run with the location and fee. It is the fact people
       * scan for, and a long en-AU date ("Wednesday 9 September 2026") wraps
       * mid-row at this width, which left separators dangling at line ends.
       */}
      <dl className="flex flex-col gap-1">
        <dt className="sr-only">Date</dt>
        <dd className="text-lg font-medium text-wa-ink">
          {date ?? "Date to be confirmed"}
        </dd>

        <dt className="sr-only">Location and registration fee</dt>
        <dd className="text-sm text-wa-ink/70">
          {secondary.join(" · ")}
        </dd>
      </dl>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          href={`/register/${event.registration_slug}`}
          className={cn(
            buttonVariants({ size: "lg" }),
            // The one place the brand colour does real work. Sized past the
            // default h-9 because this is the page's primary action and it is
            // tapped on a phone.
            "h-11 flex-1 bg-wa-sea text-base text-white hover:bg-wa-sea/90"
          )}
        >
          Register
        </Link>

        <EventQrDialog slug={event.registration_slug} eventName={event.name} />
      </div>
    </article>
  )
}
