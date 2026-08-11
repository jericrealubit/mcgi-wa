import { cn } from "@/lib/utils"

/**
 * The QR finder pattern — the three nested squares a scanner locks onto in the
 * corners of every QR code.
 *
 * This is the page's one structural nod to what the product actually is: a
 * thing you point a camera at. Used once, on the live event, and deliberately
 * not repeated as a background texture.
 */
function FinderMark() {
  return (
    <svg viewBox="0 0 9 9" className="size-3 shrink-0" aria-hidden="true">
      <rect
        x="0.75"
        y="0.75"
        width="7.5"
        height="7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <rect x="3.25" y="3.25" width="2.5" height="2.5" fill="currentColor" />
    </svg>
  )
}

/**
 * Section label. Mono and uppercase because the machine-readable register is
 * honest here — this is a product built around scanning — rather than
 * decorative.
 *
 * `live` adds the finder mark. Its colour comes from `markClassName`, kept
 * separate from the text colour so the mark can be --wa-wheat (roughly 2:1 on
 * white, and therefore never allowed to carry text) while the words stay
 * readable.
 */
export function Eyebrow({
  children,
  live = false,
  className,
  markClassName,
}: {
  children: React.ReactNode
  live?: boolean
  className?: string
  markClassName?: string
}) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 font-mono text-xs tracking-[0.18em] uppercase",
        className
      )}
    >
      {live ? (
        <span className={cn("text-wa-wheat", markClassName)}>
          <FinderMark />
        </span>
      ) : null}
      {children}
    </p>
  )
}
