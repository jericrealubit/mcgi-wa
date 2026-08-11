"use client"

import Link from "next/link"
import { useState } from "react"
import { AlertCircle, Clock, Loader2, MailCheck, SearchX } from "lucide-react"

import { Turnstile } from "@/components/turnstile"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { publicEnv } from "@/lib/env"
import { createClient } from "@/lib/supabase/client"

/** Mirrors the response of /api/auth/check-email — keep them in step. */
type CheckEmailStatus = "active" | "pending" | "not_found"

/**
 * Supabase codes that mean "that email has no account".
 *
 * Still swallowed rather than shown. By the time signInWithOtp runs we have
 * already confirmed an active profile exists, so one of these means the auth
 * project is misconfigured (sign-ups disabled), not that the person got their
 * address wrong — and telling them to check the spelling would be a lie.
 */
const SILENT_ERROR_CODES = new Set([
  "otp_disabled",
  "signup_disabled",
  "user_not_found",
])

type View =
  | { kind: "form" }
  | { kind: "sent" }
  | { kind: "pending" }
  | { kind: "not_found" }

export function LoginForm({ next }: { next?: string }) {
  const [email, setEmail] = useState("")
  const [view, setView] = useState<View>({ kind: "form" })
  const [busy, setBusy] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const address = email.trim()

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setBusy(true)
    setError(null)

    try {
      // Ask first, send second. Without this a typo produced a cheerful
      // "check your email" for a message that was never sent, and a
      // non-member received a link that dead-ends at /auth/auth-error.
      const response = await fetch("/api/auth/check-email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: address,
          turnstileToken: turnstileToken ?? undefined,
        }),
      })

      if (response.status === 429) {
        setError("Too many attempts. Wait a few minutes and try again.")
        return
      }

      if (!response.ok) {
        setError("We couldn't check that address. Please try again.")
        return
      }

      const { status } = (await response.json()) as {
        status: CheckEmailStatus
      }

      if (status === "not_found") {
        setView({ kind: "not_found" })
        return
      }

      if (status === "pending") {
        setView({ kind: "pending" })
        return
      }

      const supabase = createClient()

      // Prefer the configured canonical origin over whatever host happens to
      // be serving this page. Supabase ignores an emailRedirectTo that isn't
      // in its Redirect URLs allow list and silently falls back to the project
      // Site URL — which is how a production link ends up pointing at
      // localhost. One canonical value means one allow-list entry.
      const origin =
        publicEnv.NEXT_PUBLIC_SITE_URL ?? window.location.origin
      const callback = new URL("/auth/callback", origin)
      if (next) callback.searchParams.set("next", next)

      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: address,
        options: {
          emailRedirectTo: callback.toString(),
          // A member exists in `profiles` before they ever have an auth.users
          // row, so the first sign-in has to be allowed to mint one. Safe now
          // in a way it wasn't before: we only reach this line for a
          // confirmed active member, so a stranger's address never creates an
          // orphan auth user. link_auth_user() remains the real gate.
          shouldCreateUser: true,
        },
      })

      if (otpError && !SILENT_ERROR_CODES.has(otpError.code ?? "")) {
        setError(
          otpError.status === 429
            ? "Too many attempts. Wait a few minutes and try again."
            : "We couldn't send the link. Please try again."
        )
        return
      }

      setView({ kind: "sent" })
    } catch {
      setError("We couldn't send the link. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setView({ kind: "form" })
    setError(null)
  }

  if (view.kind === "sent") {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 text-center">
          <MailCheck className="size-10 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-medium">Check your email</h2>
          {/* Definite now, not hedged — the address has been confirmed. */}
          <p className="text-sm text-muted-foreground text-pretty">
            A sign-in link is on its way to{" "}
            <span className="font-medium text-foreground">{address}</span>. It
            expires shortly, so open it soon.
          </p>
          <Button variant="ghost" className="mt-1" onClick={reset}>
            Use a different email
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (view.kind === "pending") {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 text-center">
          <Clock className="size-10 text-amber-600 dark:text-amber-400" />
          <h2 className="text-lg font-medium">Your application is being reviewed</h2>
          <p className="text-sm text-muted-foreground text-pretty">
            A group servant still needs to approve the membership application
            for{" "}
            <span className="font-medium text-foreground">{address}</span>.
            You&rsquo;ll be able to sign in once that&rsquo;s done.
          </p>
          <Button variant="ghost" className="mt-1" onClick={reset}>
            Use a different email
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (view.kind === "not_found") {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 text-center">
          <SearchX className="size-10 text-muted-foreground" />
          <h2 className="text-lg font-medium">We couldn&rsquo;t find that email</h2>
          <p className="text-sm text-muted-foreground text-pretty">
            There&rsquo;s no member record for{" "}
            <span className="font-medium text-foreground">{address}</span>.
            Check the spelling, or apply for membership.
          </p>

          <div className="mt-1 flex flex-col items-center gap-2">
            <Link href="/signup" className={"text-sm font-medium underline underline-offset-4"}>
              Apply for membership
            </Link>
            <Button variant="ghost" onClick={reset}>
              Try another email
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardContent>
        <form className="flex flex-col gap-5" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              value={email}
              onValueChange={(value) => setEmail(value)}
              disabled={busy}
            />
          </div>

          <Button
            type="submit"
            size="lg"
            className="h-11 w-full"
            disabled={busy || address.length === 0}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Send sign-in link
          </Button>

          <Turnstile onToken={setTurnstileToken} />

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p className="text-sm text-destructive">{error}</p>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}
