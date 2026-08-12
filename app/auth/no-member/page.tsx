import Link from "next/link"
import { UserRoundX } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"

export const metadata = { title: "Not a member yet" }

/** Very light sanity check before echoing the address back onto the page. */
function displayEmail(value: string | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  return /^[^\s@]+@[^\s@]+$/.test(trimmed) && trimmed.length <= 255
    ? trimmed
    : null
}

/**
 * Shown after someone signs in with Google (or a code) using an address that is
 * not on any member record. They have already been signed out by the callback;
 * this explains why and names the address, so a member who picked the wrong
 * Google account on a shared phone sees the mistake immediately.
 */
export default async function NoMemberPage({
  searchParams,
}: PageProps<"/auth/no-member">) {
  const { email } = await searchParams
  const address = displayEmail(typeof email === "string" ? email : undefined)

  return (
    <main className="flex-1 bg-muted/30 px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2 text-center">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            MCGI WA
          </p>
          <h1 className="text-2xl font-medium text-balance">
            That account isn&rsquo;t on a member record
          </h1>
        </header>

        <Card>
          <CardContent className="flex flex-col items-center gap-4 text-center">
            <UserRoundX className="size-10 text-muted-foreground" />

            <p className="text-sm text-muted-foreground text-pretty">
              {address ? (
                <>
                  You signed in as{" "}
                  <span className="font-medium text-foreground">{address}</span>
                  , but that address isn&rsquo;t linked to a member record.
                </>
              ) : (
                <>
                  That account isn&rsquo;t linked to a member record.
                </>
              )}{" "}
              If you have another email or Google account, try that one. Your
              group servant can add the right address to your record.
            </p>

            <div className="flex flex-col items-center gap-2">
              <Link
                href="/login"
                className="text-sm font-medium underline underline-offset-4"
              >
                Try a different account
              </Link>
              <Link
                href="/signup"
                className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                Apply for membership
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
