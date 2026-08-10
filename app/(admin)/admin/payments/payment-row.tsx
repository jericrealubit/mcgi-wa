"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { TableCell, TableRow } from "@/components/ui/table"
import type { PaymentStatus } from "@/lib/types/database"

import {
  confirmPayment,
  rejectPayment,
  type PaymentActionResult,
} from "./actions"

/** The one place payment status turns into words and colour. */
const STATUS_BADGE: Record<
  PaymentStatus,
  { label: string; variant: "secondary" | "warning" | "success" | "outline" }
> = {
  unpaid: { label: "Unpaid", variant: "secondary" },
  pending_verification: { label: "Pending", variant: "warning" },
  paid: { label: "Paid", variant: "success" },
  waived: { label: "Waived", variant: "outline" },
}

export type PaymentRowProps = {
  registrationId: string
  memberName: string
  publicDigitalId: string
  groupNumber: string | null
  eventName: string
  /**
   * Fee and date arrive preformatted from the server. Formatting them here
   * instead would run Intl against the phone's locale and time zone, which
   * disagrees with the server's on the first render and shows staff a
   * different amount than the person next to them.
   */
  fee: string
  registeredAt: string
  /** Raw timestamp for `<time datetime>`. */
  registeredAtIso: string
  paymentStatus: PaymentStatus
}

/**
 * One row of the payments queue, with its sign-off controls.
 *
 * Client only because of the two buttons — the cells are plain text the server
 * already rendered once.
 */
export function PaymentRow({
  registrationId,
  memberName,
  publicDigitalId,
  groupNumber,
  eventName,
  fee,
  registeredAt,
  registeredAtIso,
  paymentStatus,
}: PaymentRowProps) {
  const [isPending, startTransition] = useTransition()
  const [rejectOpen, setRejectOpen] = useState(false)

  const badge = STATUS_BADGE[paymentStatus]

  // Mirrors the `from` lists in actions.ts. A waived fee gets neither control:
  // it was settled outside the payment flow, and this screen shouldn't be the
  // place that quietly undoes that.
  const canConfirm =
    paymentStatus === "pending_verification" || paymentStatus === "unpaid"
  const canReject =
    paymentStatus === "pending_verification" || paymentStatus === "paid"

  function run(action: () => Promise<PaymentActionResult>) {
    startTransition(async () => {
      const result = await action()

      if (result.ok) toast.success(result.message)
      else toast.error(result.message)
    })
  }

  return (
    <TableRow>
      <TableCell className="py-3">
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">{memberName}</span>
          <span className="text-xs text-muted-foreground">
            {publicDigitalId}
          </span>
        </span>
      </TableCell>

      <TableCell className="py-3 text-muted-foreground">
        {groupNumber ?? "—"}
      </TableCell>

      <TableCell className="py-3">
        <span className="block max-w-[16rem] truncate">{eventName}</span>
      </TableCell>

      <TableCell className="py-3 text-right font-medium tabular-nums">
        {fee}
      </TableCell>

      <TableCell className="py-3 text-muted-foreground">
        <time dateTime={registeredAtIso}>{registeredAt}</time>
      </TableCell>

      <TableCell className="py-3">
        <Badge variant={badge.variant}>{badge.label}</Badge>
      </TableCell>

      <TableCell className="py-3">
        {canConfirm || canReject ? (
          <span className="flex flex-wrap justify-end gap-2">
            {canConfirm ? (
              // Direct click: confirming is the common case and it is reversible
              // with the button next to it.
              <Button
                disabled={isPending}
                className="min-h-11 sm:min-h-8"
                onClick={() => run(() => confirmPayment(registrationId))}
              >
                Confirm
              </Button>
            ) : null}

            {canReject ? (
              <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
                {/*
                  Rejecting throws away a member's claim that they already paid,
                  and the trigger clears payment_confirmed_by/at as it goes, so
                  there is no trail left behind. Worth a confirmation step —
                  especially on a phone, where these buttons sit millimetres
                  apart.
                */}
                <AlertDialogTrigger
                  disabled={isPending}
                  render={
                    <Button
                      variant="destructive"
                      disabled={isPending}
                      className="min-h-11 sm:min-h-8"
                    />
                  }
                >
                  Mark unpaid
                </AlertDialogTrigger>

                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Mark this as unpaid?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {memberName} ({publicDigitalId}) said they paid {fee} for{" "}
                      {eventName}. Marking it unpaid discards that claim and
                      clears who signed it off.
                    </AlertDialogDescription>
                  </AlertDialogHeader>

                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={isPending}>
                      Keep as is
                    </AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={isPending}
                      onClick={() => {
                        setRejectOpen(false)
                        run(() => rejectPayment(registrationId))
                      }}
                    >
                      Mark unpaid
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </span>
        ) : (
          <span className="block text-right text-xs text-muted-foreground">
            No action
          </span>
        )}
      </TableCell>
    </TableRow>
  )
}
