"use client"

import { useState } from "react"
import { AlertCircle, Loader2, MailCheck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { createClient } from "@/lib/supabase/client"

/**
 * Supabase codes that mean "that email has no account".
 *
 * With `shouldCreateUser: false` a stranger's address comes back as an error
 * instead of silently provisioning an auth user. We swallow those and show the
 * same confirmation as a real send, so the form can't be used to test which
 * addresses belong to members — the same reasoning as the uniform 404 shape on
 * /api/lookup (PLAN.md §7). Anything else is a genuine fault and is shown.
 */
const SILENT_ERROR_CODES = new Set([
  "otp_disabled",
  "signup_disabled",
  "user_not_found",
])

export function LoginForm({ next }: { next?: string }) {
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    setBusy(true)
    setError(null)

    try {
      const supabase = createClient()

      const callback = new URL("/auth/callback", window.location.origin)
      if (next) callback.searchParams.set("next", next)

      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: callback.toString(),
          // Staff accounts are provisioned by an admin against an existing
          // member record. This endpoint must never mint a new auth user.
          shouldCreateUser: false,
        },
      })

      if (otpError && !SILENT_ERROR_CODES.has(otpError.code ?? "")) {
        setError(
          otpError.status === 429
            ? "Too many attempts. Wait a few minutes and try again."
            : "We couldn't send the link. Check the address and try again."
        )
        return
      }

      setSent(true)
    } catch {
      setError("We couldn't send the link. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 text-center">
          <MailCheck className="size-10 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-medium">Check your email</h2>
          <p className="text-sm text-muted-foreground text-pretty">
            If <span className="font-medium text-foreground">{email.trim()}</span>{" "}
            is on a staff record, a sign-in link is on its way. It expires
            shortly, so open it soon.
          </p>
          <Button
            variant="ghost"
            className="mt-1"
            onClick={() => {
              setSent(false)
              setError(null)
            }}
          >
            Use a different email
          </Button>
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
            disabled={busy || email.trim().length === 0}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Send sign-in link
          </Button>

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
