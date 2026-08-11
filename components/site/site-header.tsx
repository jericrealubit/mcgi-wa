"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

export type SiteNavItem = {
  href: string
  label: string
}

/**
 * Public navigation, in order.
 *
 * An array rather than hand-placed links because announcements, groups, and a
 * member area are all planned — each becomes one entry here plus a route,
 * with no surgery on the header itself. Same shape as ADMIN_NAV_ITEMS in
 * components/admin/admin-nav.tsx.
 *
 * Deliberately no hamburger menu: these fit on a 320px screen, and a menu that
 * hides two items behind a tap is worse than showing them. With "Staff" below
 * that is three visible links — revisit when this list passes four.
 */
export const SITE_NAV_ITEMS: readonly SiteNavItem[] = [
  { href: "/events", label: "Events" },
  { href: "/signup", label: "Join" },
]

function isActive(pathname: string, href: string) {
  // "/" would otherwise match every route.
  return href === "/" ? pathname === "/" : pathname.startsWith(href)
}

export function SiteHeader() {
  const pathname = usePathname()

  return (
    <header className="border-b border-border/70">
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 w-full max-w-3xl items-center gap-6 px-4"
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
                "rounded-md px-3 py-2 text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                isActive(pathname, item.href)
                  ? "font-medium text-wa-ink"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {item.label}
            </Link>
          ))}

          {/*
           * Quiet on purpose — most visitors are members, not staff. No session
           * lookup here: /admin is already gated by proxy.ts and requireStaff(),
           * so an unauthenticated tap lands on /login, and skipping the check
           * keeps every public page free of a per-request auth round trip.
           */}
          <Link
            href="/admin"
            className="rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            Staff
          </Link>
        </div>
      </nav>
    </header>
  )
}
