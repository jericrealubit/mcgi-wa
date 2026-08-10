"use client"

import { useCallback, useRef, useState, useTransition } from "react"
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  UserPlus,
  XCircle,
  type LucideIcon,
} from "lucide-react"

import { IdScanner } from "@/components/registration/id-scanner"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

import { checkIn, type CheckInResult } from "./actions"

/**
 * Door check-in surface: one camera, one manual box, one running feed.
 *
 * Everything here is shaped by the setting — a queue of people, a phone held
 * one-handed, and staff who need to know the last scan landed without reading
 * a paragraph. Hence the big banner, the persistent list, and colour that is
 * never the only signal.
 */

/**
 * How long the same ID is ignored after a scan.
 *
 * The camera fires continuously while a code is in frame, so without this a
 * single badge held up for two seconds would hit the server five times. The
 * clock restarts when the *result* lands, not when the request leaves, so a
 * slow response on venue wifi can't slip a duplicate through underneath.
 */
const REPEAT_SCAN_MS = 3000

/** One screenful of history is what staff actually refer back to. */
const FEED_LIMIT = 20

const TIME = new Intl.DateTimeFormat("en-AU", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Australia/Perth",
})

type Outcome = CheckInResult["status"]

/**
 * The whole visual language of the screen, in one table.
 *
 * Each outcome gets a distinct colour AND a distinct icon AND distinct words:
 * these phones are used outdoors in sunlight by people who may not distinguish
 * green from amber, so colour alone would not be a signal at all.
 */
const OUTCOMES: Record<
  Outcome,
  { label: string; icon: LucideIcon; tone: string; iconTone: string }
> = {
  checked_in: {
    label: "Checked in",
    icon: CheckCircle2,
    tone: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    iconTone: "text-emerald-600 dark:text-emerald-400",
  },
  registered_and_checked_in: {
    label: "Registered and checked in",
    icon: UserPlus,
    tone: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
    iconTone: "text-sky-600 dark:text-sky-400",
  },
  already: {
    label: "Already checked in",
    icon: AlertTriangle,
    tone: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
    iconTone: "text-amber-600 dark:text-amber-400",
  },
  not_found: {
    label: "Not found",
    icon: XCircle,
    tone: "border-destructive/40 bg-destructive/10 text-destructive",
    iconTone: "text-destructive",
  },
  error: {
    label: "Couldn’t check in",
    icon: XCircle,
    tone: "border-destructive/40 bg-destructive/10 text-destructive",
    iconTone: "text-destructive",
  },
}

/** Statuses that mean a person actually got through the door. */
const COUNTS_AS_CHECK_IN: readonly Outcome[] = [
  "checked_in",
  "registered_and_checked_in",
]

type FeedEntry = {
  /** Monotonic within the session — safe as a React key, unlike a timestamp. */
  key: number
  status: Outcome
  /** Who it was, or the ID we couldn't resolve. */
  heading: string
  /** The one extra line worth showing: an arrival time, or why it failed. */
  detail: string | null
  /** When this result landed, for the right-hand column of the feed. */
  at: Date
}

function formatTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value
  return Number.isNaN(date.getTime()) ? "—" : TIME.format(date)
}

/** Turn a result into the two lines the feed and the banner both render. */
function describe(
  result: CheckInResult,
  scannedId: string
): { heading: string; detail: string | null } {
  switch (result.status) {
    case "checked_in":
      return { heading: result.name, detail: `Checked in at ${formatTime(result.at)}` }
    case "registered_and_checked_in":
      return {
        heading: result.name,
        detail: "New registration — fee still unpaid",
      }
    case "already":
      return {
        heading: result.name,
        detail: result.at
          ? `Arrived ${formatTime(result.at)} — no change made`
          : "No change made",
      }
    case "not_found":
      return {
        heading: scannedId,
        detail: "No member with this ID, or they’re not in your group.",
      }
    case "error":
      return { heading: scannedId, detail: result.message }
  }
}

/** A short buzz on success. In a loud foyer it is the fastest signal there is. */
function buzz(ok: boolean) {
  if (typeof navigator === "undefined" || !("vibrate" in navigator)) return
  navigator.vibrate(ok ? 40 : [60, 60, 60])
}

export type CheckInPanelProps = {
  eventId: string
  eventName: string
}

export function CheckInPanel({ eventId, eventName }: CheckInPanelProps) {
  const [scanning, setScanning] = useState(false)
  const [manualId, setManualId] = useState("")
  const [feed, setFeed] = useState<FeedEntry[]>([])
  const [isPending, startTransition] = useTransition()

  // Refs, not state: these must be read and written inside the scanner
  // callback without queueing a render, and a stale closure here would
  // re-enable the duplicate scans this exists to stop.
  const recentRef = useRef(new Map<string, number>())
  const keyRef = useRef(0)

  const submit = useCallback(
    (rawId: string, fromCamera: boolean) => {
      const id = rawId.trim()
      if (!id) return

      const now = Date.now()
      const dedupeKey = id.toLowerCase()
      const last = recentRef.current.get(dedupeKey)

      // Only the camera is debounced. Typing an ID is a deliberate act, and a
      // staff member who retries after a failure must not be silently ignored.
      if (fromCamera && last !== undefined && now - last < REPEAT_SCAN_MS) {
        return
      }

      recentRef.current.set(dedupeKey, now)

      // Cheap prune so a long shift can't grow this without bound.
      for (const [key, seen] of recentRef.current) {
        if (now - seen > REPEAT_SCAN_MS * 10) recentRef.current.delete(key)
      }

      startTransition(async () => {
        const result = await checkIn({ eventId, publicDigitalId: id })

        // Restart the window from the response, not the request: on slow venue
        // wifi the round trip can outlast REPEAT_SCAN_MS on its own.
        recentRef.current.set(dedupeKey, Date.now())

        const { heading, detail } = describe(result, id)

        keyRef.current += 1

        setFeed((current) =>
          [
            {
              key: keyRef.current,
              status: result.status,
              heading,
              detail,
              at: new Date(),
            },
            ...current,
          ].slice(0, FEED_LIMIT)
        )

        buzz(COUNTS_AS_CHECK_IN.includes(result.status))
      })
    },
    [eventId]
  )

  const sessionCount = feed.filter((entry) =>
    COUNTS_AS_CHECK_IN.includes(entry.status)
  ).length

  const latest = feed[0] ?? null
  const latestOutcome = latest ? OUTCOMES[latest.status] : null
  const LatestIcon = latestOutcome?.icon ?? null

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <section className="flex flex-col gap-4 lg:w-[26rem] lg:shrink-0">
        <Card>
          <CardContent className="flex flex-col gap-4">
            {scanning ? (
              // Mounted for as long as the door is open. Unmounting between
              // scans would restart the camera — a second or two of black
              // screen per person, which is the whole queue.
              <IdScanner
                onDetected={(id) => submit(id, true)}
                onCancel={() => setScanning(false)}
                idleHint="Hold the member’s ID in frame."
                manualFallbackLabel="the member ID"
                cancelLabel="Stop camera"
              />
            ) : (
              <>
                <Button
                  size="lg"
                  className="h-12 w-full text-base"
                  onClick={() => setScanning(true)}
                >
                  <Camera className="size-5" aria-hidden="true" />
                  Start scanning
                </Button>
                <p className="-mt-2 text-center text-xs text-muted-foreground">
                  Opens the camera and keeps it open between members.
                </p>
              </>
            )}

            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">or</span>
              <span className="h-px flex-1 bg-border" />
            </div>

            {/*
              The damaged-badge path (PLAN.md §8.6). A native form so Enter on
              the phone keyboard submits it — staff are typing one-handed.
            */}
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                submit(manualId, false)
                setManualId("")
              }}
            >
              <Label htmlFor="manual-id">Member ID</Label>
              <div className="flex gap-2">
                <Input
                  id="manual-id"
                  name="publicDigitalId"
                  inputMode="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="M21060436E"
                  value={manualId}
                  onChange={(event) => setManualId(event.target.value)}
                  className="min-h-11"
                />
                <Button
                  type="submit"
                  variant="outline"
                  className="min-h-11 shrink-0 px-4"
                  disabled={isPending || manualId.trim().length < 4}
                >
                  {isPending ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  Check in
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                For a damaged or unreadable QR code.
              </p>
            </form>
          </CardContent>
        </Card>
      </section>

      <section className="flex min-w-0 flex-1 flex-col gap-4">
        {/*
          The banner is the answer to "did that work?" — big, one glance, and
          it stays put instead of fading like a toast. aria-live carries the
          same information to a screen reader.
        */}
        <div aria-live="polite" aria-atomic="true">
          {latest && latestOutcome && LatestIcon ? (
            <div
              className={cn(
                "flex items-start gap-3 rounded-xl border p-4",
                latestOutcome.tone
              )}
            >
              <LatestIcon
                className={cn("mt-0.5 size-6 shrink-0", latestOutcome.iconTone)}
                aria-hidden="true"
              />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-sm font-medium">{latestOutcome.label}</p>
                <p className="text-lg font-medium break-words text-foreground">
                  {latest.heading}
                </p>
                {latest.detail ? (
                  <p className="text-sm text-pretty">{latest.detail}</p>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-4">
              <p className="text-sm font-medium">Ready for {eventName}</p>
              <p className="text-sm text-muted-foreground text-pretty">
                Start the camera, or type a member ID. Results appear here and
                stay until you leave the page.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">This session</h2>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium tabular-nums text-foreground">
              {sessionCount}
            </span>{" "}
            checked in on this device
            {isPending ? " · working…" : ""}
          </p>
        </div>

        {feed.length === 0 ? (
          <div className="rounded-xl border border-dashed px-6 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              Nothing scanned yet.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {feed.map((entry) => {
              const outcome = OUTCOMES[entry.status]
              const Icon = outcome.icon

              return (
                <li
                  key={entry.key}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border px-4 py-3",
                    outcome.tone
                  )}
                >
                  <Icon
                    className={cn("mt-0.5 size-4 shrink-0", outcome.iconTone)}
                    aria-hidden="true"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="text-sm font-medium break-words text-foreground">
                      {entry.heading}
                    </p>
                    <p className="text-xs text-pretty">
                      {outcome.label}
                      {entry.detail ? ` · ${entry.detail}` : ""}
                    </p>
                  </div>
                  <time
                    dateTime={entry.at.toISOString()}
                    className="shrink-0 text-xs tabular-nums text-muted-foreground"
                  >
                    {formatTime(entry.at)}
                  </time>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
