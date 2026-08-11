import Link from "next/link"

import { Eyebrow } from "@/components/site/eyebrow"
import { SignupForm } from "@/components/signup/signup-form"

export const metadata = { title: "Join MCGI WA" }

/**
 * The membership application (PLAN.md §5, revised).
 *
 * The original rule was "no guest self-enrolment", and for *event
 * registration* that still holds — you cannot register for an event without an
 * assigned member ID. What this page adds is an application: a stranger states
 * who they are, an admin checks it at /admin/signups, and only then does a
 * member record become real.
 *
 * Static: nothing here is per-visitor, so it can be prerendered. The form is
 * the only client component, and it talks to /api/signup.
 */
export default function SignupPage() {
  return (
    <main id="content" tabIndex={-1} className="flex-1 px-4 py-10 sm:py-14">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
        <header className="flex flex-col gap-3 px-3">
          <Eyebrow className="text-muted-foreground">Membership</Eyebrow>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-wa-ink">
            Join MCGI WA
          </h1>
          <p className="text-sm text-pretty text-muted-foreground">
            Send us your details and a group servant will be in touch. Approval
            isn&rsquo;t instant — someone reads every application.
          </p>
        </header>

        <SignupForm />

        <p className="px-3 text-sm text-pretty text-muted-foreground">
          Already a member?{" "}
          <Link
            href="/login"
            className="underline underline-offset-4 hover:text-foreground"
          >
            Sign in
          </Link>{" "}
          instead. To register for an event, scan the QR code at the venue or
          browse{" "}
          <Link
            href="/events"
            className="underline underline-offset-4 hover:text-foreground"
          >
            open events
          </Link>
          .
        </p>
      </div>
    </main>
  )
}
