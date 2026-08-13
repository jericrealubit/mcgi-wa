"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import {
  Check,
  Copy,
  FileCode,
  Image as ImageIcon,
  Loader2,
  QrCode,
  TriangleAlert,
} from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { publicEnv } from "@/lib/env"
import type { EventStatus } from "@/lib/types/database"

/**
 * The printed event QR code (PLAN.md §8.1).
 *
 * This is the physical entry point to the whole product: it goes on a wall at
 * the venue, someone points a phone at it, and they land on
 * /register/<slug> — the page in app/(public)/register/[slug]/page.tsx.
 * Everything here optimises for that: high error correction, a quiet zone, a
 * large raster for printers, and a vector copy for signage.
 */

/** On-screen size. Big enough to scan straight off a laptop while testing. */
const PREVIEW_SIZE = 224

/**
 * Export size, independent of the preview.
 *
 * A QR scaled up from 224px prints as mush; 1024px covers an A4 poster at
 * roughly 130dpi, which scanners read comfortably from a few metres.
 */
const EXPORT_SIZE = 1024

/**
 * Quiet zone, in modules. The spec requires 4. qrcode.react defaults to 0,
 * which is fine on a white web page and unreadable once the code is printed
 * against a coloured background.
 */
const MARGIN_MODULES = 4

const STATUS_NOTE: Record<Exclude<EventStatus, "open">, string> = {
  draft: "This event is still a draft.",
  closed: "Registration for this event is closed.",
}

/** Trailing slashes would produce `https://host//register/slug`. */
function normaliseOrigin(value: string | undefined): string {
  if (!value) return ""
  return value.trim().replace(/\/+$/, "")
}

/** The origin never changes for the life of the document, so nothing to subscribe to. */
function subscribeToNothing() {
  return () => {}
}

function readBrowserOrigin() {
  return window.location.origin
}

function readServerOrigin() {
  return ""
}

/**
 * `window.location.origin`, read without a hydration mismatch.
 *
 * useSyncExternalStore is the supported way to do this: React renders the
 * server snapshot ("") on the server *and* during hydration, then swaps to the
 * client snapshot on the next render. Reading `window` during render would
 * mismatch, and doing it in an effect means a setState in an effect body —
 * which react-hooks/set-state-in-effect rightly rejects.
 *
 * Exported because the event form's slug preview needs the same value; both
 * modules are client modules, so the import is free.
 */
export function useOrigin(): string {
  return useSyncExternalStore(
    subscribeToNothing,
    readBrowserOrigin,
    readServerOrigin
  )
}

/**
 * Hand a Blob to the browser as a download.
 *
 * The object URL is revoked on the next tick rather than immediately: revoking
 * synchronously after `click()` cancels the download in some browsers.
 */
function saveBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob)
  const link = document.createElement("a")

  link.href = href
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()

  window.setTimeout(() => URL.revokeObjectURL(href), 0)
}

export type EventQrProps = {
  /** events.registration_slug — the last segment of the public URL. */
  slug: string
  /** Event name, used for the QR's accessible title and the download copy. */
  name: string
  /** Anything other than `open` means the public page 404s. */
  status: EventStatus
  /**
   * Override the origin the QR encodes. Useful when the printed code has to
   * point at production but the admin screen is open on another deployment.
   * Left undefined, the current browser origin is used.
   */
  baseUrl?: string
}

export function EventQr({ slug, name, status, baseUrl }: EventQrProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  // Origin precedence (spec §4.6 — NEXT_PUBLIC_SITE_URL is the single source of
  // truth for QR payloads): an explicit baseUrl wins, then the canonical env
  // origin (a build-time constant, so it is set on the very first render — the
  // printed code is deterministic in production), then the browser origin as a
  // dev-only fallback when the env var is unset. useOrigin() returns "" on the
  // server and hydrating client, then the real origin.
  const browserOrigin = useOrigin()
  const origin =
    normaliseOrigin(baseUrl) ||
    normaliseOrigin(publicEnv.NEXT_PUBLIC_SITE_URL) ||
    browserOrigin

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const url = origin ? `${origin}/register/${slug}` : ""

  /**
   * Clone the rendered SVG at export size.
   *
   * The QR has a viewBox, so overriding width/height scales it losslessly —
   * there is no need to render a second, hidden QR at 1024px.
   */
  function serialiseSvg(): string | null {
    const svg = svgRef.current
    if (!svg) return null

    const clone = svg.cloneNode(true) as SVGSVGElement
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg")
    clone.setAttribute("width", String(EXPORT_SIZE))
    clone.setAttribute("height", String(EXPORT_SIZE))

    return new XMLSerializer().serializeToString(clone)
  }

  async function downloadPng() {
    const markup = serialiseSvg()
    if (!markup) return

    setBusy(true)
    const source = URL.createObjectURL(
      new Blob([markup], { type: "image/svg+xml;charset=utf-8" })
    )

    try {
      const image = new Image(EXPORT_SIZE, EXPORT_SIZE)

      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error("svg-decode-failed"))
        image.src = source
      })

      const canvas = document.createElement("canvas")
      canvas.width = EXPORT_SIZE
      canvas.height = EXPORT_SIZE

      const context = canvas.getContext("2d")
      if (!context) throw new Error("canvas-unavailable")

      // Paint white first. A transparent PNG comes out of many printers as a
      // blank page, and the QR modules are black on nothing.
      context.fillStyle = "#ffffff"
      context.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE)
      context.drawImage(image, 0, 0, EXPORT_SIZE, EXPORT_SIZE)

      const png = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, "image/png")
      })
      if (!png) throw new Error("encode-failed")

      saveBlob(png, `${slug}-qr.png`)
      toast.success(`Saved ${slug}-qr.png`)
    } catch {
      toast.error("We couldn't create the PNG. Try the SVG download instead.")
    } finally {
      URL.revokeObjectURL(source)
      setBusy(false)
    }
  }

  function downloadSvg() {
    const markup = serialiseSvg()
    if (!markup) return

    saveBlob(
      new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${markup}`], {
        type: "image/svg+xml;charset=utf-8",
      }),
      `${slug}-qr.svg`
    )
    toast.success(`Saved ${slug}-qr.svg`)
  }

  async function copyUrl() {
    if (!url) return

    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      toast.error("Copying isn't available here — select the link and copy it.")
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {status !== "open" ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="text-pretty">
            {STATUS_NOTE[status]} Anyone who scans this code sees a
            &ldquo;page not found&rdquo; until registration is open. The code
            itself stays valid, so it is safe to print now.
          </span>
        </p>
      ) : null}

      <div className="flex flex-col items-center gap-3">
        {url ? (
          <div className="rounded-xl border bg-white p-3">
            <QRCodeSVG
              ref={svgRef}
              value={url}
              size={PREVIEW_SIZE}
              // Highest error correction: these get printed, laminated, and
              // scuffed against a wall for a whole day.
              level="H"
              marginSize={MARGIN_MODULES}
              bgColor="#ffffff"
              fgColor="#000000"
              title={`Registration QR code for ${name}`}
            />
          </div>
        ) : (
          // Until the effect has run we don't know the origin, and a QR built
          // from a guess would send people to the wrong host.
          <Skeleton
            className="rounded-xl"
            style={{ width: PREVIEW_SIZE + 24, height: PREVIEW_SIZE + 24 }}
          />
        )}

        <div className="flex w-full flex-col items-center gap-2">
          <p className="text-xs text-muted-foreground">Scanning this opens</p>
          <div className="flex w-full items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border bg-muted/50 px-3 py-2 text-xs whitespace-nowrap select-all">
              {url || `/register/${slug}`}
            </code>
            <Button
              type="button"
              variant="outline"
              className="h-9 shrink-0"
              onClick={copyUrl}
              disabled={!url}
              aria-label="Copy the registration link"
            >
              {copied ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          className="h-11 flex-1 sm:h-9"
          onClick={downloadPng}
          disabled={!url || busy}
        >
          {busy ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <ImageIcon aria-hidden="true" />
          )}
          Download PNG
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11 flex-1 sm:h-9"
          onClick={downloadSvg}
          disabled={!url}
        >
          <FileCode aria-hidden="true" />
          Download SVG
        </Button>
      </div>

      <p className="text-xs text-muted-foreground text-pretty">
        The PNG is {EXPORT_SIZE}px square on a white background — big enough for
        an A4 poster. The SVG is vector, so use that if a printer asks for
        artwork.
      </p>
    </div>
  )
}

export type EventQrDialogProps = EventQrProps & {
  /** Override the trigger's text. Defaults to "QR code". */
  triggerLabel?: string
}

/** The QR panel behind a dialog, for the events table's action column. */
export function EventQrDialog({
  slug,
  name,
  status,
  baseUrl,
  triggerLabel,
}: EventQrDialogProps) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" className="h-9" />}>
        <QrCode aria-hidden="true" />
        {triggerLabel ?? "QR code"}
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Registration QR code</DialogTitle>
          <DialogDescription className="text-pretty">
            Print this and put it where people arrive for {name}. Scanning it
            opens the registration form — no sign-in, no app.
          </DialogDescription>
        </DialogHeader>

        <EventQr slug={slug} name={name} status={status} baseUrl={baseUrl} />

        <DialogFooter>
          <DialogClose render={<Button variant="outline" className="h-11 sm:h-9" />}>
            Done
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
