"use client"

import { useEffect, useState, useTransition } from "react"
import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  MailCheck,
} from "lucide-react"

import { GoogleIcon } from "@/components/auth/google-icon"
import { OtpInput } from "@/components/auth/otp-input"
import { Turnstile } from "@/components/turnstile"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  sendEmailCode,
  startGoogleSignIn,
  verifyEmailCode,
} from "@/app/actions/auth-actions"
import { OTP_LENGTH, RESEND_COOLDOWN_SECONDS } from "@/lib/otp"

type Step =
  | { kind: "choose" }
  | { kind: "code"; email: string }

/**
 * The sign-in card. Two ways in: Google (primary) and a 6-digit email code.
 * Magic links are gone — nothing here produces a clickable-link auth path.
 *
 * `embedded` is detected server-side from the user agent. Inside an in-app
 * browser Google returns `disallowed_useragent`, so we hide the Google button,
 * explain the problem, and lead with the code instead.
 */
export function SignIn({
  next,
  embedded,
}: {
  next?: string
  embedded: boolean
}) {
  const [step, setStep] = useState<Step>({ kind: "choose" })
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)

  if (step.kind === "code") {
    return (
      <CodeStep
        email={step.email}
        next={next}
        turnstileToken={turnstileToken}
        onBack={() => setStep({ kind: "choose" })}
      />
    )
  }

  return (
    <ChooseStep
      next={next}
      embedded={embedded}
      turnstileToken={turnstileToken}
      onTurnstileToken={setTurnstileToken}
      onCodeSent={(email) => setStep({ kind: "code", email })}
    />
  )
}

// ---------------------------------------------------------------------------
// Step 1 — Google + email
// ---------------------------------------------------------------------------

function ChooseStep({
  next,
  embedded,
  turnstileToken,
  onTurnstileToken,
  onCodeSent,
}: {
  next?: string
  embedded: boolean
  turnstileToken: string | null
  onTurnstileToken: (token: string | null) => void
  onCodeSent: (email: string) => void
}) {
  const [email, setEmail] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [googlePending, startGoogle] = useTransition()
  const [sending, startSending] = useTransition()
  const [copied, setCopied] = useState(false)

  const address = email.trim()

  function handleGoogle() {
    setError(null)
    startGoogle(async () => {
      const result = await startGoogleSignIn(next)
      if (!result.ok) {
        setError(result.message)
        return
      }
      // Full navigation to Google's consent screen.
      window.location.assign(result.url)
    })
  }

  function handleSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    startSending(async () => {
      const result = await sendEmailCode({
        email: address,
        next,
        turnstileToken: turnstileToken ?? undefined,
      })
      if (!result.ok) {
        setError(result.message)
        return
      }
      onCodeSent(address)
    })
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard can be blocked; the address bar is still there to copy from.
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        {embedded ? (
          <div
            role="note"
            className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm"
          >
            <p className="font-medium text-amber-700 dark:text-amber-400">
              Open this page in your browser
            </p>
            <p className="text-muted-foreground text-pretty">
              Google sign-in doesn&rsquo;t work inside this app. Tap the menu and
              choose &ldquo;Open in browser&rdquo;, or use the email code below.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={copyLink}
            >
              {copied ? "Link copied" : "Copy link"}
            </Button>
          </div>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-11 w-full"
              onClick={handleGoogle}
              disabled={googlePending}
            >
              {googlePending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <GoogleIcon className="size-4" />
              )}
              Continue with Google
            </Button>

            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground">or</span>
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        )}

        <form className="flex flex-col gap-3" onSubmit={handleSend}>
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
              disabled={sending}
            />
          </div>

          <Button
            type="submit"
            size="lg"
            className="h-11 w-full"
            variant={embedded ? "default" : "secondary"}
            disabled={sending || address.length === 0}
          >
            {sending ? <Loader2 className="size-4 animate-spin" /> : null}
            Email me a code
          </Button>

          <Turnstile onToken={onTurnstileToken} />
        </form>

        {error ? <ErrorNote message={error} /> : null}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Step 2 — enter the code
// ---------------------------------------------------------------------------

function CodeStep({
  email,
  next,
  turnstileToken,
  onBack,
}: {
  email: string
  next?: string
  turnstileToken: string | null
  onBack: () => void
}) {
  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [verifying, startVerifying] = useTransition()
  const [resending, startResending] = useTransition()
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS)

  // Tick the resend cooldown down to zero.
  useEffect(() => {
    if (cooldown <= 0) return
    const id = setInterval(() => setCooldown((s) => s - 1), 1000)
    return () => clearInterval(id)
  }, [cooldown])

  function submit(value: string) {
    setError(null)
    startVerifying(async () => {
      const result = await verifyEmailCode({ email, token: value, next })
      if (!result.ok) {
        setError(result.message)
        setCode("")
        return
      }
      // Full navigation so the freshly set session cookies are sent.
      window.location.assign(result.redirectTo)
    })
  }

  function handleResend() {
    setError(null)
    startResending(async () => {
      const result = await sendEmailCode({
        email,
        next,
        turnstileToken: turnstileToken ?? undefined,
      })
      if (!result.ok) {
        setError(result.message)
        if ("retryAfterSeconds" in result) setCooldown(result.retryAfterSeconds)
        return
      }
      setCooldown(RESEND_COOLDOWN_SECONDS)
    })
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <MailCheck className="size-9 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-lg font-medium">Enter your code</h2>
          <p className="text-sm text-muted-foreground text-pretty">
            We sent a {OTP_LENGTH}-digit code to{" "}
            <span className="font-medium text-foreground">{email}</span>.
          </p>
        </div>

        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (code.length === OTP_LENGTH) submit(code)
          }}
        >
          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={submit}
            disabled={verifying}
            invalid={Boolean(error)}
            id="otp"
          />

          <Button
            type="submit"
            size="lg"
            className="h-11 w-full"
            disabled={verifying || code.length !== OTP_LENGTH}
          >
            {verifying ? <Loader2 className="size-4 animate-spin" /> : null}
            Sign in
          </Button>
        </form>

        {error ? <ErrorNote message={error} /> : null}

        <div className="flex items-center justify-between text-sm">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <ArrowLeft className="size-3.5" />
            Change email
          </button>

          <button
            type="button"
            onClick={handleResend}
            disabled={cooldown > 0 || resending}
            className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:pointer-events-none disabled:opacity-60"
          >
            {resending
              ? "Sending…"
              : cooldown > 0
                ? `Resend in ${cooldown}s`
                : "Resend code"}
          </button>
        </div>
      </CardContent>
    </Card>
  )
}

function ErrorNote({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
      <p className="text-sm text-destructive">{message}</p>
    </div>
  )
}
