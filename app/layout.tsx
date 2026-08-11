import type { Metadata } from "next"
import { Archivo, Geist, Geist_Mono } from "next/font/google"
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
    <html
      lang="en-AU"
      className={`${geistSans.variable} ${geistMono.variable} ${archivo.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  )
}
