import Link from "next/link"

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
  { href: "/events", label: "Events" },
  { href: "/signup", label: "Join MCGI WA" },
  { href: "/login", label: "Sign in" },
]

const linkClass =
  "rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border/70">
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

        <p className="border-t border-border/70 pt-6 text-xs text-pretty text-muted-foreground">
          &copy; {new Date().getFullYear()} Members Church of God International
          &mdash; Western Australia
        </p>
      </div>
    </footer>
  )
}
