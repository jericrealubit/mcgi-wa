"use client"

import { ThemeProvider as NextThemesProvider } from "next-themes"

/**
 * Wraps next-themes so the root layout can stay a Server Component.
 *
 * The provider itself has to be a client component (it reads localStorage and
 * `prefers-color-scheme`), but only this file crosses the boundary — every
 * page below it still renders on the server.
 *
 * Configuration lives at the call site in app/layout.tsx rather than being
 * hard-coded here, so this file has nothing to say about *which* themes exist.
 */
export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider {...props}>{children}</NextThemesProvider>
}
