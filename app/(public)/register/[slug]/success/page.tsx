import Link from "next/link"
import { CircleCheck } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import type { PaymentStatus } from "@/lib/types/database"

export const dynamic = "force-dynamic"

export const metadata = { title: "You're registered" }

const PAYMENT_COPY: Record<
  PaymentStatus,
  { label: string; variant: "success" | "warning" | "secondary"; hint: string }
> = {
  paid: {
    label: "Paid",
    variant: "success",
    hint: "Your payment is confirmed.",
  },
  pending_verification: {
    label: "Payment pending confirmation",
    variant: "warning",
    hint: "A secretary will confirm your payment at the event.",
  },
  unpaid: {
    label: "Pay later",
    variant: "secondary",
    hint: "Settle the fee with your group servant before the event.",
  },
  waived: {
    label: "Fee waived",
    variant: "success",
    hint: "No payment needed.",
  },
}

function isPaymentStatus(value: string): value is PaymentStatus {
  return value in PAYMENT_COPY
}

export default async function RegistrationSuccessPage({
  params,
  searchParams,
}: PageProps<"/register/[slug]/success">) {
  const { slug } = await params
  const { name, payment } = await searchParams

  const displayName = typeof name === "string" ? name : null
  const paymentRaw = typeof payment === "string" ? payment : "unpaid"
  const paymentState = isPaymentStatus(paymentRaw) ? paymentRaw : "unpaid"
  const copy = PAYMENT_COPY[paymentState]

  return (
    <main id="content" tabIndex={-1} className="flex flex-1 items-center bg-muted/30 px-4 py-10">
      <div className="mx-auto w-full max-w-md">
        <Card className="shadow-sm">
          <CardContent className="flex flex-col items-center gap-4 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-emerald-500/10">
              <CircleCheck
                className="size-7 text-emerald-700 dark:text-emerald-400"
                aria-hidden="true"
              />
            </span>

            <div className="flex flex-col gap-1">
              <h1 className="font-display text-xl font-bold tracking-tight text-wa-ink">
                You&rsquo;re registered
              </h1>
              {displayName ? (
                <p className="font-display text-2xl font-extrabold tracking-tight text-balance text-wa-ink">
                  {displayName}
                </p>
              ) : null}
            </div>

            <Badge variant={copy.variant}>{copy.label}</Badge>

            <p className="text-sm text-muted-foreground text-pretty">
              {copy.hint}
            </p>

            <p className="text-sm text-muted-foreground text-pretty">
              Bring your ID on the day so a group servant can check you in.
            </p>

            <Link
              href={`/register/${slug}`}
              className="rounded-sm text-sm text-wa-sea underline underline-offset-4 hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              Register someone else
            </Link>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
