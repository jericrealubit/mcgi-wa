import Link from "next/link"
import { Flame } from "lucide-react"

import { Eyebrow } from "@/components/site/eyebrow"

/**
 * Site footer.
 *
 * Everything here is a route that exists or a fact that is true. No address,
 * phone number, service time, or social link — this is a real congregation and
 * inventing its contact details to fill a column would be worse than the empty
 * space. When someone supplies the real ones, they go in the left column under
 * the description.
 *
 * Three links do not make three columns. One list, one rule, and the wordmark
 * carrying the way home.
 */

const FOOTER_LINKS = [
  { href: "/about", label: "About" },
  { href: "/events", label: "Events" },
  { href: "/signup", label: "Join MCGI WA" },
  { href: "/login", label: "Sign in" },
]

const linkClass =
  "rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border/70">
      <div
        aria-hidden="true"
        className="h-px w-full bg-gradient-to-r from-transparent via-wa-sea/30 to-transparent"
      />

      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-10">
        <div className="flex flex-col gap-8 sm:flex-row sm:justify-between">
          <div className="flex max-w-sm flex-col gap-2">
            <Link
              href="/"
              className="self-start font-display text-base font-extrabold tracking-tight text-wa-ink transition-opacity hover:opacity-70 focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              MCGI WA
            </Link>

            <p className="text-sm text-pretty text-muted-foreground">
              Event registration and member records for the Western Australia
              chapter.
            </p>
          </div>

          <nav aria-label="Footer">
            <Eyebrow className="mb-2 text-muted-foreground">Explore</Eyebrow>
            <ul className="flex flex-col gap-2">
              {FOOTER_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className={linkClass}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="flex flex-col items-center justify-between gap-4 border-t border-border/70 pt-8 sm:flex-row">
          <p className="text-xs text-pretty text-muted-foreground">
            &copy; {new Date().getFullYear()} Members Church of God
            International &mdash; Western Australia
          </p>

          {/* Build credit. The flame and smoke are decorative, so they are
              aria-hidden. They animate unconditionally by explicit choice —
              this site has no global prefers-reduced-motion kill-switch to
              exempt them from, so nothing further is needed here. */}
          <div className="relative flex items-center gap-2 overflow-visible rounded-full border-2 border-line-strong bg-paper px-3.5 py-1.5 font-mono text-xs text-muted-foreground">
            {/* `overflow-visible` matters, and it has to hold all the way up the
                chain: the smoke travels 72px, far past both the badge's own box
                and the pill's. The pill is `overflow-visible` too (it has a
                rounded border, which is exactly the sort of thing that clips),
                and the puffs sit at `bottom-3` — the flame's tip — so they rise
                clear of it rather than out from behind the icon body. */}
            <span
              aria-hidden="true"
              className="relative flex h-4 w-4 shrink-0 items-end justify-center overflow-visible"
            >
              {/* Two grey smoke puffs and one warm ember, blown off the flame.
                  --smoke is theme-aware so the puffs read against either
                  background. */}
              <span className="pointer-events-none absolute bottom-3 h-2 w-2 rounded-full bg-smoke/80 blur-[2px] animate-smoke-1" />
              <span className="pointer-events-none absolute bottom-3 left-0 h-2.5 w-2.5 rounded-full bg-hivis/45 blur-[3px] animate-smoke-2" />
              <span className="pointer-events-none absolute bottom-3 right-0 h-1.5 w-1.5 rounded-full bg-smoke/70 blur-[2px] animate-smoke-3" />
              {/* `origin-bottom` so the flare stretches up out of the wick
                  rather than scaling about the icon's centre. */}
              <Flame className="h-4 w-4 origin-bottom text-hivis animate-flame" />
            </span>

            <span className="text-foreground">Smoked &amp; Coded by:</span>

            <a
              href="https://www.linkedin.com/in/jericrealubit"
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex items-center gap-1 font-semibold text-source transition duration-200 hover:text-hivis-text"
            >
              jeric
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 fill-current transition-transform group-hover:scale-110"
              >
                <path d="M20.45 20.45h-3.55v-5.57c0-1.33-.02-3.03-1.85-3.03-1.85 0-2.14 1.45-2.14 2.94v5.66H9.36V9h3.41v1.56h.05c.47-.9 1.63-1.85 3.36-1.85 3.6 0 4.27 2.37 4.27 5.45v6.29ZM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12ZM7.12 20.45H3.56V9h3.56v11.45Z" />
              </svg>
              <span className="sr-only"> — LinkedIn profile</span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}
