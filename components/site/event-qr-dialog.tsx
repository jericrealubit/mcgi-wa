"use client"

import { useSyncExternalStore } from "react"
import { QRCodeSVG } from "qrcode.react"
import { QrCode } from "lucide-react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { publicEnv } from "@/lib/env"

/** Nothing to subscribe to — the origin cannot change without a navigation. */
const noopSubscribe = () => () => {}

/** Trailing slashes would produce `https://host//register/slug`. */
function normaliseOrigin(value: string | undefined): string {
  if (!value) return ""
  return value.trim().replace(/\/+$/, "")
}

/**
 * The page's origin, without touching `window` during server render.
 *
 * An effect would work but trips `react-hooks/set-state-in-effect`;
 * useSyncExternalStore gives the same hydration guarantee declaratively. The
 * server snapshot is "" so the first client render matches the HTML, then the
 * real origin swaps in.
 */
function useOrigin() {
  return useSyncExternalStore(
    noopSubscribe,
    () => window.location.origin,
    () => ""
  )
}

/**
 * Shows the same code the admin prints for a wall poster.
 *
 * The real use: a group servant holds their phone up after a service so
 * several people scan at once. That is why this exists on a page the visitor
 * has already reached — it is for showing to somebody else, not for scanning
 * yourself.
 */
export function EventQrDialog({
  slug,
  eventName,
}: {
  slug: string
  eventName: string
}) {
  // Prefer the canonical env origin (spec §4.6 — single source of truth for QR
  // payloads), available on the first render; fall back to the browser origin
  // in local dev where NEXT_PUBLIC_SITE_URL is unset.
  const browserOrigin = useOrigin()
  const origin = normaliseOrigin(publicEnv.NEXT_PUBLIC_SITE_URL) || browserOrigin
  const url = origin ? `${origin}/register/${slug}` : ""

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="outline" size="lg" className="h-11">
            <QrCode />
            Show QR code
          </Button>
        }
      />

      <DialogContent>
        <DialogHeader>
          <DialogTitle>{eventName}</DialogTitle>
          <DialogDescription>
            Point a camera at this code to open the registration page.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4">
          {/*
           * Always white, in both themes. A dark-mode QR with an inverted or
           * transparent background is a code that phones refuse to read, and
           * marginSize is the quiet zone the spec requires — qrcode.react
           * defaults it to 0, which is the usual reason a generated code
           * scans on one device and not another.
           */}
          <div className="rounded-lg bg-white p-4">
            {url ? (
              <QRCodeSVG value={url} size={224} level="H" marginSize={4} />
            ) : (
              <div className="size-56" aria-hidden="true" />
            )}
          </div>

          <p className="text-center font-mono text-xs break-all text-muted-foreground">
            {url || `/register/${slug}`}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
