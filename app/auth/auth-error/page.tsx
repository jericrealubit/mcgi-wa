import Link from "next/link"
import { TriangleAlert } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"

export const metadata = { title: "Sign-in problem" }

/**
 * Every reason code the callback route can emit, mapped to plain English.
 * The codes are deliberately coarse — they say what the person should do
 * next, not what went wrong inside Supabase.
 */
const REASON_COPY: Record<string, string> = {
  no_profile:
    "That email signed in successfully, but no member record is linked to it. Ask an administrator to add your email to your member record, then try again.",
  missing_code:
    "That sign-in link was incomplete. Open the most recent link from your email, or request a new one.",
  exchange_failed:
    "That sign-in link has expired or has already been used. Request a new one.",
  link_failed:
    "We couldn't finish signing you in. Try again, and see an administrator if it keeps happening.",
}

const FALLBACK =
  "We couldn't finish signing you in. Request a new link and try again."

export default async function AuthErrorPage({
  searchParams,
}: PageProps<"/auth/auth-error">) {
  const { reason } = await searchParams
  const message =
    (typeof reason === "string" ? REASON_COPY[reason] : undefined) ?? FALLBACK

  return (
    <main className="flex-1 bg-muted/30 px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2 text-center">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            MCGI WA
          </p>
          <h1 className="text-2xl font-medium text-balance">
            We couldn&rsquo;t sign you in
          </h1>
        </header>

        <Card>
          <CardContent className="flex flex-col items-center gap-4 text-center">
            <TriangleAlert className="size-10 text-amber-600 dark:text-amber-400" />

            <p className="text-sm text-muted-foreground text-pretty">
              {message}
            </p>

            <Link
              href="/login"
              className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Back to sign in
            </Link>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
