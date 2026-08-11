"use client"

import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"

import { Button } from "@/components/ui/button"
import { useMounted } from "@/hooks/use-mounted"
import { cn } from "@/lib/utils"

/**
 * Day / night switch.
 *
 * One button, not a menu. components/site/site-header.tsx already argues the
 * house position — "a menu that hides two items behind a tap is worse than
 * showing them" — and a dropdown to pick between two themes would contradict
 * it. The canonical shadcn theme switcher is a dropdown; this is deliberately
 * not that.
 *
 * There is no explicit "system" option, and the omission is the point rather
 * than a gap: the provider defaults to `system`, so anyone who never touches
 * this follows their device — which is the setting that actually matters. The
 * button is for the person who wants to disagree with their device, and once
 * they have said so, next-themes remembers it.
 *
 * "Day" and "night" rather than "light" and "dark": this is read by members
 * before a service, not by engineers, and the plain words are the ones they
 * would use.
 */
export function ThemeToggle({
  withLabel = false,
  className,
}: {
  /**
   * Show the word beside the icon. On for the admin sidebar and the member
   * shell, where the neighbouring Sign out control is labelled and a bare icon
   * would read as unfinished. Off in the public header, where space is tight
   * and the icon sits among text links that explain themselves.
   */
  withLabel?: boolean
  className?: string
}) {
  const { resolvedTheme, setTheme } = useTheme()
  const mounted = useMounted()

  // Until the client has rendered we do not know which theme is active, and
  // guessing means showing a sun that flips to a moon a frame later. Hold the
  // space instead so nothing around it moves when the real control arrives.
  if (!mounted) {
    return (
      <span
        aria-hidden="true"
        className={cn(withLabel ? "h-9 w-24" : "size-9", className)}
      />
    )
  }

  const isNight = resolvedTheme === "dark"
  const label = isNight ? "Switch to day theme" : "Switch to night theme"

  return (
    <Button
      type="button"
      variant="ghost"
      size={withLabel ? "lg" : "icon-lg"}
      className={className}
      onClick={() => setTheme(isNight ? "light" : "dark")}
      // The label says what the tap does, not what is currently on — a control
      // named for its outcome is the one people can act on without guessing.
      aria-label={withLabel ? undefined : label}
      title={withLabel ? undefined : label}
    >
      {isNight ? (
        <Sun className="size-4" aria-hidden="true" />
      ) : (
        <Moon className="size-4" aria-hidden="true" />
      )}
      {withLabel ? label : null}
    </Button>
  )
}
