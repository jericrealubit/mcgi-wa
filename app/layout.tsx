import type { Metadata } from "next"
import { Archivo, Geist, Geist_Mono } from "next/font/google"

import { ThemeProvider } from "@/components/theme-provider"
import { publicEnv } from "@/lib/env"

import "./globals.css"

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

/**
 * Display face for the public pages only — event posters, page titles.
 * Loaded at heavy weights because that is the whole point of it; the admin UI
 * never reaches for this and stays on Geist.
 */
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
})

export const metadata: Metadata = {
  // Single source of truth for absolute metadata URLs (Open Graph, canonical).
  // NEXT_PUBLIC_SITE_URL is the canonical origin (spec §4.6); the localhost
  // fallback keeps `next build` and local dev working when it is unset.
  metadataBase: new URL(
    publicEnv.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"
  ),
  // `template` lets every page keep exporting a bare title — the admin screens
  // already do (`export const metadata = { title: "Dashboard" }`) and now
  // render as "Dashboard · MCGI WA" without touching any of them.
  title: {
    default: "MCGI WA",
    template: "%s · MCGI WA",
  },
  description:
    "Events and registration for Members Church of God International, Western Australia.",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning is required by next-themes and scoped to this
    // one element: it writes `class="dark"` and `style="color-scheme"` onto
    // <html> in a blocking script before React hydrates, so the server markup
    // and the client's first read legitimately differ here and nowhere else.
    <html
      lang="en-AU"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${archivo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {/*
         * `class` because globals.css declares
         * `@custom-variant dark (&:is(.dark *))` and puts every token under a
         * `.dark` block — the attribute strategy has to match the stylesheet.
         *
         * `system` as the default so an untouched visitor gets whatever their
         * phone is already set to, which at an evening service is night.
         *
         * disableTransitionOnChange kills the CSS transitions for the frame in
         * which the theme flips. Without it every bordered and coloured element
         * animates its own way to the new palette at once, which reads as a
         * glitch rather than a change.
         */}
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  )
}
