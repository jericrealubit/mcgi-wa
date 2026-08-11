"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { AlertCircle, Loader2, QrCode, X } from "lucide-react"

import { IdScanner } from "@/components/registration/id-scanner"
import { Turnstile } from "@/components/turnstile"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { normalizeMobile } from "@/lib/mobile"

/**
 * The membership application form (/signup).
 *
 * This is NOT event registration — that flow is anonymous and lives in
 * components/registration/registration-form.tsx. This creates a `pending`
 * profile that an admin approves at /admin/signups, and it deliberately
 * collects nothing that carries authority: no member ID, no group, no role.
 * Those are what an approval grants, and submit_member_signup() has no
 * parameter for any of them.
 *
 * Success is always the same screen, even when the email is already on a
 * member record — see the route handler for why.
 */

const ERROR_COPY: Record<string, string> = {
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
  verification_failed:
    "We couldn't verify this device. Refresh the page and try again.",
  invalid_request: "Check the details you entered and try again.",
}

function messageFor(code: string | undefined) {
  return (
    (code && ERROR_COPY[code]) ??
    "Something went wrong. Please try again, or speak to a group servant."
  )
}

/**
 * Matches `groups.locale` ("en", "tl"). Kept short on purpose — an applicant
 * picking from twenty languages is a worse experience than a servant fixing
 * one field at approval.
 */
const LOCALE_ITEMS = [
  { value: "", label: "Prefer not to say" },
  { value: "en", label: "English" },
  { value: "tl", label: "Tagalog" },
]

export function SignupForm() {
  const router = useRouter()

  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [mobile, setMobile] = useState("")
  const [email, setEmail] = useState("")
  const [homeAddress, setHomeAddress] = useState("")
  const [churchId, setChurchId] = useState("")
  const [locale, setLocale] = useState("")
  const [baptismDate, setBaptismDate] = useState("")

  /**
   * Optional. Only applicants who already hold a physical MCGI card have one —
   * people baptised elsewhere, or long-time attendees who were never entered
   * into this system.
   *
   * It is a claim, not an identity. The server stores it in
   * `claimed_digital_id`, never in `public_digital_id`, and nothing is granted
   * on the strength of it — a servant reads it off the application and decides.
   * So there is no verification step here and no error state for a card that
   * turns out to belong to somebody else; that conversation happens at
   * approval, not on this form.
   */
  const [claimedDigitalId, setClaimedDigitalId] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)

  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Mirrors the zod refine in the route handler, so the common mistake is
  // caught before a round trip. The server still checks — this is only UX.
  const mobileValid = normalizeMobile(mobile) !== null

  const canSubmit =
    !busy &&
    // Submitting mid-scan would navigate away with the camera still live.
    !scanning &&
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    email.trim().length > 0 &&
    mobileValid

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return

    setBusy(true)
    setError(null)

    try {
      const res = await fetch("/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          mobile: mobile.trim(),
          email: email.trim(),
          homeAddress: homeAddress.trim(),
          churchId: churchId.trim(),
          locale,
          baptismDate,
          claimedDigitalId: claimedDigitalId ?? undefined,
          turnstileToken: turnstileToken ?? undefined,
        }),
      })

      const payload = (await res.json()) as { ok?: boolean; error?: string }

      if (!res.ok || !payload.ok) {
        setError(messageFor(payload.error))
        return
      }

      router.push("/signup/success")
    } catch {
      setError(messageFor(undefined))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardContent>
        <form className="flex flex-col gap-5" onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="firstName">First name</Label>
              <Input
                id="firstName"
                name="firstName"
                required
                autoComplete="given-name"
                className="h-11 sm:h-9"
                value={firstName}
                onValueChange={setFirstName}
                disabled={busy}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="lastName">Last name</Label>
              <Input
                id="lastName"
                name="lastName"
                required
                autoComplete="family-name"
                className="h-11 sm:h-9"
                value={lastName}
                onValueChange={setLastName}
                disabled={busy}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="mobile">Mobile number</Label>
            <Input
              id="mobile"
              name="mobile"
              required
              inputMode="tel"
              autoComplete="tel"
              placeholder="0412 345 678"
              className="h-11 sm:h-9"
              value={mobile}
              onValueChange={setMobile}
              disabled={busy}
              aria-invalid={mobile.length > 0 && !mobileValid}
              aria-describedby="mobile-hint"
            />
            <p id="mobile-hint" className="text-xs text-muted-foreground">
              {mobile.length > 0 && !mobileValid
                ? "That doesn't look like a mobile number yet."
                : "Used to check you in at events once you're approved."}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="email">Email address</Label>
            <Input
              id="email"
              name="email"
              type="email"
              required
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              className="h-11 sm:h-9"
              value={email}
              onValueChange={setEmail}
              disabled={busy}
              aria-describedby="email-hint"
            />
            <p id="email-hint" className="text-xs text-muted-foreground">
              This is how you&rsquo;ll sign in after a servant approves you.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="homeAddress">Home address (optional)</Label>
            <Input
              id="homeAddress"
              name="homeAddress"
              autoComplete="street-address"
              className="h-11 sm:h-9"
              value={homeAddress}
              onValueChange={setHomeAddress}
              disabled={busy}
            />
          </div>

          {/*
            Optional, and last in the "about you" block on purpose: most
            applicants have no card, and leading with a camera prompt would
            imply they need one.
          */}
          <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3">
            <span className="text-sm font-medium">
              Already have an MCGI ID card? (optional)
            </span>

            {scanning ? (
              <IdScanner
                onDetected={(id) => {
                  setClaimedDigitalId(id)
                  setScanning(false)
                }}
                onCancel={() => setScanning(false)}
                idleHint="Point your camera at the QR code on your ID card."
                manualFallbackLabel="the rest of your details"
                cancelLabel="Skip this"
              />
            ) : claimedDigitalId ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-col gap-0.5">
                  <span className="font-mono text-sm">{claimedDigitalId}</span>
                  <span className="text-xs text-muted-foreground">
                    A servant will check this against your card.
                  </span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9"
                  onClick={() => setClaimedDigitalId(null)}
                  disabled={busy}
                >
                  <X className="size-4" aria-hidden="true" />
                  Remove
                </Button>
              </div>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full sm:h-9"
                  onClick={() => {
                    setError(null)
                    setScanning(true)
                  }}
                  disabled={busy}
                >
                  <QrCode className="size-4" aria-hidden="true" />
                  Scan my ID card
                </Button>
                <p className="text-xs text-pretty text-muted-foreground">
                  Opens your camera to read the QR code on the card. Skip this
                  if you don&rsquo;t have one yet — it won&rsquo;t hold up your
                  application.
                </p>
              </>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="churchId">Church ID (optional)</Label>
              <Input
                id="churchId"
                name="churchId"
                className="h-11 sm:h-9"
                value={churchId}
                onValueChange={setChurchId}
                disabled={busy}
                aria-describedby="churchId-hint"
              />
              <p id="churchId-hint" className="text-xs text-muted-foreground">
                Leave blank if you don&rsquo;t know it.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="baptismDate">Baptism date (optional)</Label>
              <Input
                id="baptismDate"
                name="baptismDate"
                type="date"
                className="h-11 sm:h-9"
                value={baptismDate}
                onValueChange={setBaptismDate}
                disabled={busy}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="locale">Preferred language (optional)</Label>
            <Select
              items={LOCALE_ITEMS}
              value={locale}
              disabled={busy}
              onValueChange={(value) => setLocale(String(value ?? ""))}
            >
              <SelectTrigger id="locale" className="h-11 w-full sm:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LOCALE_ITEMS.map((item) => (
                  <SelectItem
                    key={item.value}
                    value={item.value}
                    className="min-h-11"
                  >
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            type="submit"
            size="lg"
            className="h-12 w-full text-base"
            disabled={!canSubmit}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Send my application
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
