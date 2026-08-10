import Link from "next/link"

import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export type StatCardProps = {
  /** What the number is, e.g. "Pending payment verification". */
  label: string
  /**
   * The number itself. Pass `null` when it could not be loaded — the tile then
   * shows an em dash instead of a plausible-looking 0.
   */
  value: number | string | null
  /**
   * Small line under the value: a unit, a qualifier, or — when `value` is
   * null — why it's missing. Rendered in destructive colour in that case.
   */
  hint?: string
  /** Accent styling. Use on at most one tile per screen or it stops meaning anything. */
  emphasis?: boolean
  /** Makes the whole tile a link. Omit it and the tile is inert. */
  href?: string
}

/** Shared count tile for the dashboard and any screen that leads with numbers. */
export function StatCard({
  label,
  value,
  hint,
  emphasis,
  href,
}: StatCardProps) {
  const failed = value === null

  const card = (
    <Card
      className={cn(
        "h-full gap-1 p-5",
        emphasis && "border-primary/40 bg-primary/5",
        href && "transition-colors hover:bg-muted/50"
      )}
    >
      <span className="text-sm text-muted-foreground text-pretty">{label}</span>
      <span
        className={cn(
          "text-3xl font-medium tabular-nums",
          failed && "text-muted-foreground"
        )}
      >
        {failed ? "—" : value}
      </span>
      {hint ? (
        <span
          className={cn(
            "text-xs",
            failed ? "text-destructive" : "text-muted-foreground"
          )}
        >
          {hint}
        </span>
      ) : null}
    </Card>
  )

  if (!href) return card

  return (
    <Link
      href={href}
      className="rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {card}
    </Link>
  )
}
