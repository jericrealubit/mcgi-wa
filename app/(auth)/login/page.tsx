import { headers } from "next/headers"

import { SignIn } from "@/components/auth/sign-in"
import { safeNextPath } from "@/lib/auth"
import { isEmbeddedBrowser } from "@/lib/embedded-browser"

// Members and staff both sign in here; /auth/callback and /auth/post-signin
// route each to the right place afterwards.
export const metadata = { title: "Sign in" }

export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const { next } = await searchParams

  // The proxy appends ?next=/admin/... when it bounces an unauthenticated
  // request. Re-validate here rather than trusting it — anyone can type it.
  const nextPath = safeNextPath(typeof next === "string" ? next : null)

  // Detected server-side so the first paint already leads with the code path
  // inside an in-app browser, with no client flash of a Google button that
  // would only error.
  const embedded = isEmbeddedBrowser((await headers()).get("user-agent"))

  return (
    <main className="flex-1 bg-muted/30 px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2 text-center">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            MCGI WA
          </p>
          <h1 className="text-2xl font-medium text-balance">Sign in</h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Continue with Google, or we&rsquo;ll email you a 6-digit code. No
            password to remember.
          </p>
        </header>

        <SignIn next={nextPath ?? undefined} embedded={embedded} />

        <p className="text-center text-sm text-muted-foreground text-pretty">
          Registering for an event? You don&rsquo;t need to sign in — use the
          link or QR code from your group servant.
        </p>
      </div>
    </main>
  )
}
