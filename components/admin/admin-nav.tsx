"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  CalendarDays,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  ScanLine,
  ShieldCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react"

import { SignOutButton } from "@/components/auth/sign-out-button"
import { ThemeToggle } from "@/components/theme-toggle"
import { ROLE_LABELS, roleAtLeast } from "@/lib/roles"
import type { AppRole } from "@/lib/types/database"
import { cn } from "@/lib/utils"

export type AdminNavItem = {
  href: string
  label: string
  icon: LucideIcon
  /** Lowest role that sees this link. Convenience only — see below. */
  minRole: AppRole
}

/**
 * Every admin route, in nav order.
 *
 * Exported as a const so the screens added later import it instead of each
 * editing this file. Routes that don't exist yet are listed anyway; they 404
 * until their task lands, which is expected.
 *
 * IMPORTANT: `minRole` hides links, and that is *all* it does. It is not the
 * permission model. Every screen re-checks with requireRole() server-side and
 * RLS in Postgres is the actual boundary — a group servant who types
 * /admin/payments gets bounced by the page, not by this array.
 */
export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  {
    href: "/admin",
    label: "Dashboard",
    icon: LayoutDashboard,
    minRole: "group_servant",
  },
  {
    href: "/admin/registrations",
    label: "Registrations",
    icon: ClipboardList,
    minRole: "group_servant",
  },
  {
    href: "/admin/check-in",
    label: "Check-in",
    icon: ScanLine,
    minRole: "group_servant",
  },
  {
    href: "/admin/payments",
    label: "Payments",
    icon: CreditCard,
    minRole: "secretary",
  },
  {
    href: "/admin/members",
    label: "Members",
    icon: Users,
    minRole: "group_servant",
  },
  {
    href: "/admin/signups",
    label: "Applications",
    icon: UserPlus,
    // Admin, not group_servant: a pending application has no group, and
    // oversees_group(null) is true only for admin and super_admin, so nobody
    // below that can see the rows the screen is made of.
    minRole: "admin",
  },
  {
    href: "/admin/events",
    label: "Events",
    icon: CalendarDays,
    minRole: "admin",
  },
  {
    href: "/admin/roles",
    label: "Roles",
    icon: ShieldCheck,
    minRole: "super_admin",
  },
]

/**
 * /admin is the prefix of every other admin route, so it matches exactly —
 * a startsWith check would light up Dashboard on every child screen.
 */
export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/admin") return pathname === "/admin"
  return pathname === href || pathname.startsWith(`${href}/`)
}

export type AdminNavProps = {
  role: AppRole
  /** Who's signed in — staff share phones at events, so this is worth the space. */
  name: string
}

export function AdminNav({ role, name }: AdminNavProps) {
  const pathname = usePathname()
  const items = ADMIN_NAV_ITEMS.filter((item) => roleAtLeast(role, item.minRole))

  return (
    <nav
      aria-label="Admin"
      className="flex flex-col gap-3 sm:w-56 sm:shrink-0 sm:gap-5"
    >
      <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-start sm:gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="text-xs text-muted-foreground">{ROLE_LABELS[role]}</p>
        </div>
        {/*
          Worth having on these screens rather than only on the public site:
          check-in runs off a phone in a hall whose lighting nobody chose.
          Icon-only, so the pair stays narrow enough to sit on one line at the
          top of a 320px viewport.
        */}
        <div className="flex shrink-0 items-center gap-1">
          <ThemeToggle />
          <SignOutButton />
        </div>
      </div>

      {/*
        Phones are the event-day device: a horizontally scrolling tab strip
        under sm (bled to the screen edge so it reads as scrollable), a plain
        vertical sidebar from sm up.
      */}
      <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-col sm:overflow-x-visible sm:px-0 sm:pb-0">
        {items.map((item) => {
          const Icon = item.icon
          const active = isNavItemActive(pathname, item.href)

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active
                    ? "bg-secondary font-medium text-secondary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
