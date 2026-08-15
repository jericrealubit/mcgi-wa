import Link from "next/link"

import { Eyebrow } from "@/components/site/eyebrow"

export const metadata = { title: "About" }

const linkClass =
  "rounded-sm text-wa-sea underline underline-offset-4 hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

/**
 * What this site is, for whoever lands here without context. Public
 * functionality only — how the church runs check-in, payments, or roles
 * behind the scenes is not this audience's concern. Static: nothing here is
 * per-visitor, so it can be prerendered like the signup page.
 */
export default function AboutPage() {
  return (
    <main id="content" tabIndex={-1} className="flex-1 px-4 py-10 sm:py-14">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-12">
        <header className="flex flex-col gap-3 px-3">
          <Eyebrow className="text-muted-foreground">About</Eyebrow>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-wa-ink">
            MCGI WA online
          </h1>
          <p className="text-sm text-pretty text-muted-foreground">
            Event registration and member records for the Members Church of
            God International, Western Australia chapter. Here&rsquo;s what
            you can do here.
          </p>
        </header>

        <section className="flex flex-col gap-2 px-3">
          <h2 className="font-display text-xl font-bold tracking-tight text-wa-ink">
            Events &amp; registering
          </h2>
          <p className="text-sm text-pretty text-muted-foreground">
            Browse what&rsquo;s{" "}
            <Link href="/events" className={linkClass}>
              currently open
            </Link>{" "}
            and register in a couple of minutes — no account needed.
            Registering gives you a QR code; that&rsquo;s what gets scanned at
            the door, so hold onto the confirmation.
          </p>
        </section>

        <section className="flex flex-col gap-2 px-3">
          <h2 className="font-display text-xl font-bold tracking-tight text-wa-ink">
            Joining
          </h2>
          <p className="text-sm text-pretty text-muted-foreground">
            Not yet part of the WA chapter?{" "}
            <Link href="/signup" className={linkClass}>
              Send us your details
            </Link>{" "}
            and a group servant will follow up. Applications are reviewed by a
            person, not approved instantly.
          </p>
        </section>

        <section className="flex flex-col gap-2 px-3">
          <h2 className="font-display text-xl font-bold tracking-tight text-wa-ink">
            Member account
          </h2>
          <p className="text-sm text-pretty text-muted-foreground">
            Members{" "}
            <Link href="/login" className={linkClass}>
              sign in
            </Link>{" "}
            with a Google account or a one-time code emailed to them — no
            passwords. Signing in unlocks a dashboard with a digital member ID
            (its own QR code) and an editable profile.
          </p>
        </section>
      </div>
    </main>
  )
}
