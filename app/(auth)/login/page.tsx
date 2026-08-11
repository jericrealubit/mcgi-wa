import { LoginForm } from "@/components/auth/login-form"
import { safeNextPath } from "@/lib/auth"

// Was "Staff sign in", from when staff held the only accounts. Members sign in
// here too now, and /auth/callback sends each of them to the right place.
export const metadata = { title: "Sign in" }

export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const { next } = await searchParams

  // The proxy appends ?next=/admin/... when it bounces an unauthenticated
  // request. Re-validate here rather than trusting it — anyone can type it.
  const nextPath = safeNextPath(typeof next === "string" ? next : null)

  return (
    <main className="flex-1 bg-muted/30 px-4 py-10">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6">
        <header className="flex flex-col gap-2 text-center">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            MCGI WA
          </p>
          <h1 className="text-2xl font-medium text-balance">Sign in</h1>
          <p className="text-sm text-muted-foreground text-pretty">
            Enter the email address on your member record and we&rsquo;ll send a
            one-time sign-in link. There is no password to remember.
          </p>
        </header>

        <LoginForm next={nextPath ?? undefined} />

        <p className="text-center text-sm text-muted-foreground text-pretty">
          Registering for an event? You don&rsquo;t need to sign in — use the
          link or QR code from your group servant.
        </p>
      </div>
    </main>
  )
}
