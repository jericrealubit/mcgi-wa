"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { ThemeToggle } from "@/components/theme-toggle"
import { useScrolled } from "@/hooks/use-scrolled"
import { cn } from "@/lib/utils"

export type SiteNavItem = {
  href: string
  label: string
}

/**
 * Public navigation, in order.
 *
 * An array rather than hand-placed links because announcements, groups, and
 * more member pages are all planned — each becomes one entry here plus a
 * route, with no surgery on the header itself. Same shape as ADMIN_NAV_ITEMS in
 * components/admin/admin-nav.tsx.
 *
 * These are places on the site. "Sign in" is deliberately NOT one of them — it
 * is an account action, and the header keeps the two apart (see below).
 *
 * Still deliberately no hamburger menu: a menu that hides two items behind a
 * tap is worse than showing them. On a 320px screen the bar wraps to a second
 * line instead, which costs a few pixels and hides nothing. Revisit when this
 * list passes four.
 */
export const SITE_NAV_ITEMS: readonly SiteNavItem[] = [
  { href: "/about", label: "About" },
  { href: "/events", label: "Events" },
  { href: "/signup", label: "Join" },
]

function isActive(pathname: string, href: string) {
  // "/" would otherwise match every route.
  return href === "/" ? pathname === "/" : pathname.startsWith(href)
}

const linkClass =
  "rounded-md px-3 py-2 text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

export function SiteHeader() {
  const pathname = usePathname()
  const signInActive = isActive(pathname, "/login")
  const scrolled = useScrolled()

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b backdrop-blur-md transition-[background-color,box-shadow,border-color] duration-200 supports-[backdrop-filter]:bg-background/70",
        scrolled
          ? "border-border bg-background/95 shadow-sm"
          : "border-border/70 bg-background/80"
      )}
    >
      {/*
        First thing in the tab order and invisible until it has focus. Cheap to
        add, and the difference between "tab past four links on every page" and
        "tab once" for anyone driving this by keyboard or switch.
      */}
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:ring-3 focus:ring-ring/50 focus:outline-none"
      >
        Skip to content
      </a>

      <nav
        aria-label="Main"
        className="mx-auto flex min-h-16 w-full max-w-3xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2"
      >
        <Link
          href="/"
          className="font-display text-base font-extrabold tracking-tight text-wa-ink transition-opacity hover:opacity-70 focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          MCGI WA
        </Link>

        <div className="ml-auto flex items-center gap-1">
          {SITE_NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(pathname, item.href) ? "page" : undefined}
              className={cn(
                linkClass,
                isActive(pathname, item.href)
                  ? "font-medium text-wa-ink"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {item.label}
            </Link>
          ))}

          {/*
            Where the site ends and your account begins. The rule is doing real
            work: everything left of it is a page you can read without signing
            in, everything right of it is about you and your device.
          */}
          <span
            aria-hidden="true"
            className="mx-1 hidden h-4 w-px bg-border sm:block"
          />

          {/*
            Was "Staff", pointing at /admin, from when staff were the only
            people with accounts. Members have their own area now, and /login
            routes each of them to the right one — so the honest label is the
            action, not the audience.
          */}
          <Link
            href="/login"
            aria-current={signInActive ? "page" : undefined}
            className={cn(
              linkClass,
              signInActive
                ? "font-medium text-wa-ink"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Sign in
          </Link>

          <ThemeToggle />
        </div>
      </nav>
    </header>
  )
}
