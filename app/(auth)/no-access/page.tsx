import Link from "next/link"
import { redirect } from "next/navigation"
import { Lock } from "lucide-react"

import { signOut } from "@/app/actions/auth"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { getSessionProfile } from "@/lib/auth"

export const metadata = { title: "No access" }

/**
 * Where requireStaff()/requireRole() send a signed-in user who isn't staff.
 *
 * This page must stay OUTSIDE the /admin segment: Task 3 gates the /admin
 * layout with requireStaff(), so a no-access page nested under it would fail
 * its own gate and redirect to itself forever.
 */
export default async function NoAccessPage() {
  const session = await getSessionProfile()

  // Nobody signed in — nothing to explain, send them to the form instead.
  if (!session) redirect("/login")

  const { profile } = session

  return (
    <main className="flex flex-1 items-center bg-muted/30 px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2 text-center">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            MCGI WA
          </p>
          <h1 className="text-2xl font-medium text-balance">
            You&rsquo;re signed in, but this area is for staff
          </h1>
        </header>

        <Card>
          <CardContent className="flex flex-col items-center gap-4 text-center">
            <Lock className="size-10 text-muted-foreground" />

            <p className="text-sm text-muted-foreground text-pretty">
              Signed in as{" "}
              <span className="font-medium text-foreground">
                {profile.first_name} {profile.last_name}
              </span>
              . If you should have staff access, ask an administrator to update
              your role, then sign in again.
            </p>

            {/*
              This used to be a dead end — the only way out was to sign out. A
              member has their own area now, so offer it: they arrived here
              because /admin isn't theirs, not because nothing is.
            */}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button size="lg" render={<Link href="/dashboard" />}>
                Go to my account
              </Button>

              <form action={signOut}>
                <Button
                  type="submit"
                  variant="outline"
                  size="lg"
                  className="w-full"
                >
                  Sign out
                </Button>
              </form>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
