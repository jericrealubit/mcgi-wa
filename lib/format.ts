/**
 * Shared display formatting for events.
 *
 * `formatDate` and `formatFee` were written inline in four and two places
 * respectively (the register page, the admin dashboard, admin events, and
 * check-in). New code uses these; the existing copies can adopt them whenever
 * those files are next touched.
 *
 * Everything is en-AU: this is a Western Australian chapter, and en-US would
 * render 9/12 as September 12th on a page read mostly on phones.
 */

/**
 * `events.event_date` is a Postgres `date` — no time, no zone. Parsing the bare
 * string would make the browser read it as UTC midnight and show the previous
 * day to anyone west of Greenwich, which is everyone here. Pinning T00:00:00
 * forces local-midnight instead.
 */
function parseEventDate(date: string) {
  return new Date(`${date}T00:00:00`)
}

/** Long form for a page heading: "Saturday, 12 September 2026". */
export function formatEventDate(date: string | null): string | null {
  if (!date) return null

  return new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parseEventDate(date))
}

/** Compact form for lists and rows: "Sat 12 Sep". */
export function formatEventDateShort(date: string | null): string | null {
  if (!date) return null

  return new Intl.DateTimeFormat("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(parseEventDate(date))
}

/**
 * Most MCGI WA events are free, and "$0.00" reads like a broken price rather
 * than an invitation. Say "Free".
 */
export function formatFee(fee: number): string {
  if (fee <= 0) return "Free"

  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: "AUD",
  }).format(fee)
}
