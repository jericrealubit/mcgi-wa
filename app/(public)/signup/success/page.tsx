import Link from "next/link"
import { MailCheck } from "lucide-react"

import { Card, CardContent } from "@/components/ui/card"

export const metadata = { title: "Application received" }

/**
 * Shown for every accepted submission — including one whose email or mobile
 * already belongs to a member, which submit_member_signup() swallows. That is
 * the point: this page must read the same whether or not the applicant is
 * already on the roll, or it becomes a way to test addresses against it.
 *
 * So the copy promises a person will be in touch, and never claims a new
 * record was created.
 */
export default function SignupSuccessPage() {
  return (
    <main
      id="content"
      tabIndex={-1}
      className="flex flex-1 items-center bg-muted/30 px-4 py-10 sm:py-14"
    >
      <div className="mx-auto w-full max-w-md">
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center gap-4 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-emerald-500/10">
              <MailCheck
                className="size-7 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
            </span>

            <h1 className="font-display text-xl font-bold tracking-tight text-wa-ink">
              We&rsquo;ve got your details
            </h1>

            <p className="text-sm text-pretty text-muted-foreground">
              A group servant will review your application and get in touch on
              the mobile number you gave us. Once you&rsquo;re approved
              you&rsquo;ll be able to sign in with your email address.
            </p>

            <p className="text-sm text-pretty text-muted-foreground">
              Nothing else to do for now — you don&rsquo;t need to submit it
              again.
            </p>

            <Link
              href="/events"
              className="rounded-sm text-sm text-wa-sea underline underline-offset-4 hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              See what&rsquo;s coming up
            </Link>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
