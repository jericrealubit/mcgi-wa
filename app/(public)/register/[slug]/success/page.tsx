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
        <Card>
          <CardContent className="flex flex-col items-center gap-4 text-center">
            <CircleCheck className="size-12 text-emerald-600 dark:text-emerald-400" />

            <div className="flex flex-col gap-1">
              <h1 className="text-xl font-medium">You&rsquo;re registered</h1>
              {displayName ? (
                <p className="text-2xl font-medium text-balance">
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
              className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Register someone else
            </Link>
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
