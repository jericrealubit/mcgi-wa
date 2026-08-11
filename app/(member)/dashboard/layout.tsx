import Link from "next/link"
import { Clock, IdCard, LayoutDashboard, UserRound } from "lucide-react"

import { SignOutButton } from "@/components/auth/sign-out-button"
import { ThemeToggle } from "@/components/theme-toggle"
import { Card, CardContent } from "@/components/ui/card"
import { Toaster } from "@/components/ui/sonner"
import { requireRole } from "@/lib/auth"
import { isStaff } from "@/lib/roles"

export const metadata = { title: "My account" }

/**
 * The member area shell.
 *
 * requireRole("member") passes for every profile — ROLE_RANK.member is 0 — and
 * that is intended: this gate is about being a *linked* profile, not about
 * rank. Someone with a session but no member record never gets here, because
 * requireRole() redirects them to /no-access.
 *
 * The status branch below is the second half of the signup flow. A pending or
 * rejected applicant has a real session (link_auth_user() binds them by email
 * like anyone else) but is not a member: they have no member ID, and the
 * registration RPCs refuse them. Showing them the dashboard would be a
 * dashboard full of blanks, so they get an explanation instead.
 *
 * They keep access to nothing else here — every dashboard page re-reads the
 * session itself, and RLS in Postgres is what actually limits them to their own
 * row.
 */

const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/id", label: "My ID", icon: IdCard },
  { href: "/dashboard/profile", label: "My details", icon: UserRound },
]

export default async function MemberLayout({
  children,
}: LayoutProps<"/dashboard">) {
  const { profile } = await requireRole("member")

  const name =
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    profile.email ||
    "Member"

  if (profile.status !== "active") {
    return (
      <main className="flex flex-1 items-center bg-muted/30 px-4 py-10">
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Card>
            <CardContent className="flex flex-col items-center gap-4 text-center">
              <Clock className="size-10 text-muted-foreground" />

              <h1 className="text-lg font-medium text-balance">
                {profile.status === "pending"
                  ? "Your application is being reviewed"
                  : "Your application wasn't approved"}
              </h1>

              <p className="text-sm text-pretty text-muted-foreground">
                {profile.status === "pending" ? (
                  <>
                    Thanks {profile.first_name} — a group servant still has to
                    check your details. Once they do, your member ID and your
                    registrations appear here.
                  </>
                ) : (
                  <>
                    Speak to a group servant if you think this is a mistake.
                    They can look up what was submitted.
                  </>
                )}
              </p>

              <div className="flex items-center gap-1">
                <ThemeToggle />
                <SignOutButton />
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    )
  }

  return (
    // The root layout owns <html>/<body> with `min-h-full flex flex-col`, so
    // this is a flex child, not a page shell — same arrangement as /admin.
    <div className="flex-1 bg-muted/30">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:py-10">
        <header className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="text-xs text-muted-foreground">
              {profile.public_digital_id ?? "Member"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <ThemeToggle />
            <SignOutButton />
          </div>
        </header>

        {/*
          A horizontally scrolling strip on phones, which is the device this is
          read on, matching AdminNav. Three items, so no menu.
        */}
        <nav aria-label="My account">
          <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    {item.label}
                  </Link>
                </li>
              )
            })}

            {/* Staff use both areas; a member never sees this. */}
            {isStaff(profile.role) ? (
              <li>
                <Link
                  href="/admin"
                  className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  Staff area
                </Link>
              </li>
            ) : null}
          </ul>
        </nav>

        <main className="min-w-0">{children}</main>
      </div>
      <Toaster />
    </div>
  )
}
