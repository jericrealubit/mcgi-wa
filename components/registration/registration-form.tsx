"use client"

import { useCallback, useState } from "react"
import { useRouter } from "next/navigation"
import { AlertCircle, Loader2, QrCode, UserCheck } from "lucide-react"

import { IdScanner } from "@/components/registration/id-scanner"
import {
  PaymentChoiceField,
  type PaymentChoice,
} from "@/components/registration/payment-choice"
import { Turnstile } from "@/components/turnstile"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { RegistrationMethod } from "@/lib/types/database"

type Mode = "idle" | "scanning"

type FoundMember = {
  identifier: string
  displayName: string
  groupNumber: string | null
  alreadyRegistered: boolean
  method: RegistrationMethod
}

const ERROR_COPY: Record<string, string> = {
  member_not_found:
    "We couldn't find your record. Please see a group servant to get registered.",
  event_not_open: "Registration for this event is closed.",
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
  verification_failed:
    "We couldn't verify this device. Refresh the page and try again.",
  invalid_request: "Check the details you entered and try again.",
}

function messageFor(code: string | undefined) {
  return (
    (code && ERROR_COPY[code]) ??
    "Something went wrong. Please try again, or see a group servant."
  )
}

export function RegistrationForm({ eventSlug }: { eventSlug: string }) {
  const router = useRouter()

  const [mode, setMode] = useState<Mode>("idle")
  const [manualIdentifier, setManualIdentifier] = useState("")
  const [payment, setPayment] = useState<PaymentChoice>("pay_later")
  const [confirmPayment, setConfirmPayment] = useState<PaymentChoice>("pay_later")
  const [member, setMember] = useState<FoundMember | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const lookup = useCallback(
    async (identifier: string, method: RegistrationMethod) => {
      setBusy(true)
      setError(null)

      try {
        const res = await fetch("/api/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            identifier,
            eventSlug,
            turnstileToken: turnstileToken ?? undefined,
          }),
        })

        const payload = (await res.json()) as {
          member?: {
            displayName: string
            groupNumber: string | null
            alreadyRegistered: boolean
          }
          error?: string
        }

        if (!res.ok || !payload.member) {
          setError(messageFor(payload.error))
          setMode("idle")
          return
        }

        setMember({
          identifier,
          displayName: payload.member.displayName,
          groupNumber: payload.member.groupNumber,
          alreadyRegistered: payload.member.alreadyRegistered,
          method,
        })
        setConfirmPayment(payment)
        setMode("idle")
      } catch {
        setError(messageFor(undefined))
        setMode("idle")
      } finally {
        setBusy(false)
      }
    },
    [eventSlug, payment, turnstileToken]
  )

  const submit = useCallback(async () => {
    if (!member) return

    setBusy(true)
    setError(null)

    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: member.identifier,
          eventSlug,
          declaredPaid: confirmPayment === "paid",
          method: member.method,
          turnstileToken: turnstileToken ?? undefined,
        }),
      })

      const payload = (await res.json()) as {
        displayName?: string
        paymentState?: string
        error?: string
      }

      if (!res.ok || !payload.displayName) {
        setError(messageFor(payload.error))
        setMember(null)
        return
      }

      const query = new URLSearchParams({
        name: payload.displayName,
        payment: payload.paymentState ?? "unpaid",
      })

      router.push(`/register/${eventSlug}/success?${query.toString()}`)
    } catch {
      setError(messageFor(undefined))
    } finally {
      setBusy(false)
    }
  }, [confirmPayment, eventSlug, member, router, turnstileToken])

  const manualDisabled = busy || manualIdentifier.trim().length < 3

  return (
    <>
      <Card>
        <CardContent className="flex flex-col gap-5">
          {mode === "scanning" ? (
            <IdScanner
              onDetected={(id) => void lookup(id, "self_scan")}
              onCancel={() => setMode("idle")}
            />
          ) : (
            <>
              <Button
                size="lg"
                className="h-12 w-full text-base"
                onClick={() => {
                  setError(null)
                  setMode("scanning")
                }}
                disabled={busy}
              >
                <QrCode className="size-5" />
                Scan my ID
              </Button>
              <p className="-mt-3 text-center text-xs text-muted-foreground">
                Opens your camera to read the QR code on your ID.
              </p>

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">or</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="identifier">Mobile number or member ID</Label>
                <Input
                  id="identifier"
                  name="identifier"
                  inputMode="text"
                  autoComplete="tel"
                  placeholder="0412 345 678"
                  value={manualIdentifier}
                  onValueChange={(value) => setManualIdentifier(value)}
                  disabled={busy}
                />
              </div>

              <PaymentChoiceField
                idPrefix="manual"
                value={payment}
                onChange={setPayment}
              />

              <Button
                size="lg"
                variant="outline"
                className="h-11 w-full"
                onClick={() =>
                  void lookup(manualIdentifier.trim(), "self_manual")
                }
                disabled={manualDisabled}
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                Register
              </Button>

              <Turnstile onToken={setTurnstileToken} />
            </>
          )}

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p className="text-sm text-destructive">{error}</p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Dialog
        open={member !== null}
        onOpenChange={(open) => {
          if (!open) setMember(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <UserCheck className="mx-auto size-7 text-emerald-600 dark:text-emerald-400" />
            <DialogTitle>Is this you?</DialogTitle>
            <DialogDescription className="text-lg font-medium text-foreground">
              {member?.displayName}
            </DialogDescription>
            {member?.groupNumber ? (
              <p className="text-sm text-muted-foreground">
                Group {member.groupNumber}
              </p>
            ) : null}
          </DialogHeader>

          {member?.alreadyRegistered ? (
            <p className="rounded-lg bg-muted p-3 text-center text-sm text-muted-foreground">
              You&rsquo;re already registered for this event. Submitting again
              won&rsquo;t create a duplicate.
            </p>
          ) : null}

          <PaymentChoiceField
            idPrefix="confirm"
            value={confirmPayment}
            onChange={setConfirmPayment}
          />

          <DialogFooter>
            <Button
              size="lg"
              className="h-11 w-full"
              onClick={() => void submit()}
              disabled={busy}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Confirm registration
            </Button>
            <Button
              variant="ghost"
              size="lg"
              className="w-full"
              onClick={() => setMember(null)}
              disabled={busy}
            >
              Not me — try again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
