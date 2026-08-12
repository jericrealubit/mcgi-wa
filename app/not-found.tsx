import Link from "next/link"
import { MapPinOff } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const metadata = { title: "Page not found" }

/**
 * Shown for an unmatched URL and for any explicit notFound() call.
 *
 * The most likely visitor here is not someone who mistyped a URL — it is a
 * member who scanned a printed QR code for an event that has since been
 * closed or moved back to draft. `app/(public)/register/[slug]/page.tsx`
 * calls notFound() in exactly that case, deliberately, so a draft event does
 * not leak its existence. The copy leads with that explanation and gives them
 * somewhere to go, rather than telling them the page "does not exist" when
 * they are holding a flyer that says otherwise.
 *
 * A Server Component: unlike error.tsx, not-found.tsx has no interactive
 * props to wire up.
 */
export default function NotFound() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
        <MapPinOff className="size-10 text-muted-foreground" />

        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight">
            We couldn&rsquo;t find that page
          </h1>
          <p className="text-sm text-pretty text-muted-foreground">
            If you scanned a QR code, registration for that event may have
            closed. Check what&rsquo;s open, or ask your group servant.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href="/events"
            className={cn(buttonVariants({ size: "lg" }), "h-11")}
          >
            See open events
          </Link>
          <Link
            href="/"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "h-11"
            )}
          >
            Go to the home page
          </Link>
        </div>
      </div>
    </main>
  )
}
