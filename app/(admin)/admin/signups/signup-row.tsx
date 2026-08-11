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
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { TableCell, TableRow } from "@/components/ui/table"
import { ROLE_LABELS } from "@/lib/roles"
import type { AppRole } from "@/lib/types/database"

import {
  approveSignup,
  rejectSignup,
  type SignupActionResult,
} from "./actions"

/**
 * One pending application, with the approve dialog behind it.
 *
 * Approval is a form rather than a single button because it is the moment
 * three things get decided that the applicant could not state themselves: the
 * member ID from their physical card, which group they belong to, and their
 * role. Those are exactly the columns guard_profile_privileges() protects, and
 * handing them to approve_member_signup() together is what keeps the row from
 * ever existing as "active but unidentifiable".
 *
 * Rejection sits behind an AlertDialog: it is not destructive in the sense of
 * deleting anything (the row is kept, see reject_member_signup), but it is the
 * end of the road for that application and the two buttons sit close together
 * on a phone.
 */

export type GroupOption = { value: string; label: string }

export type SignupListItem = {
  id: string
  firstName: string
  lastName: string
  mobileNumber: string | null
  email: string | null
  homeAddress: string | null
  churchId: string
  locale: string | null
  baptismDate: string | null
  /**
   * Member ID the applicant scanned off their own card. UNVERIFIED — it is
   * shown so staff can compare it with the physical card, and it pre-fills the
   * approve dialog. It grants nothing on its own.
   */
  claimedDigitalId: string | null
  submittedAt: string
  submittedAtIso: string
}

/** Sentinel for "no group" — Base UI's Select has no null-valued item. */
const NO_GROUP = "__none__"

const ROLE_ITEMS = (
  ["member", "group_servant", "secretary", "deacon", "admin"] as const
).map((role) => ({ value: role, label: ROLE_LABELS[role] }))

export type SignupRowProps = {
  signup: SignupListItem
  groupOptions: GroupOption[]
  /**
   * Whether the viewer may hand out a role above `member`. Mirrors
   * guard_profile_privileges(): role changes are super_admin only, and
   * approve_member_signup() raises the same error if this is wrong.
   */
  canAssignRole: boolean
}

export function SignupRow({
  signup,
  groupOptions,
  canAssignRole,
}: SignupRowProps) {
  const [isPending, startTransition] = useTransition()
  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)

  // Pre-filled from the scan when there was one, so the common case is read
  // the card, glance at the field, approve. Still an editable input: the whole
  // point of the review is that a servant can disagree with it.
  const [publicDigitalId, setPublicDigitalId] = useState(
    signup.claimedDigitalId ?? ""
  )
  const [churchId, setChurchId] = useState(signup.churchId)
  const [groupId, setGroupId] = useState(NO_GROUP)
  const [role, setRole] = useState<AppRole>("member")

  const fullName = `${signup.firstName} ${signup.lastName}`

  function run(action: () => Promise<SignupActionResult>) {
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
          <span className="font-medium">{fullName}</span>
          <span className="text-xs text-muted-foreground">
            {signup.email ?? "No email"}
          </span>
        </span>
      </TableCell>

      <TableCell className="py-3 whitespace-nowrap">
        {signup.claimedDigitalId ? (
          <span className="font-mono text-xs">{signup.claimedDigitalId}</span>
        ) : (
          <span className="text-muted-foreground">Not scanned</span>
        )}
      </TableCell>

      <TableCell className="py-3 whitespace-nowrap text-muted-foreground">
        {signup.mobileNumber ?? "—"}
      </TableCell>

      <TableCell className="py-3 text-muted-foreground">
        <span className="block max-w-[14rem] truncate">
          {signup.homeAddress ?? "—"}
        </span>
      </TableCell>

      <TableCell className="py-3 whitespace-nowrap text-muted-foreground">
        {signup.baptismDate ?? "—"}
      </TableCell>

      <TableCell className="py-3 whitespace-nowrap text-muted-foreground">
        <time dateTime={signup.submittedAtIso}>{signup.submittedAt}</time>
      </TableCell>

      <TableCell className="py-3">
        <span className="flex flex-wrap justify-end gap-2">
          <Dialog open={approveOpen} onOpenChange={setApproveOpen}>
            <DialogTrigger
              disabled={isPending}
              render={<Button disabled={isPending} className="min-h-11 sm:min-h-8" />}
            >
              Approve
            </DialogTrigger>

            <DialogContent className="max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Approve {fullName}</DialogTitle>
                <DialogDescription className="text-pretty">
                  {signup.claimedDigitalId
                    ? "They scanned their own card, so the member ID below is filled in for you — check it against the card before approving. Nothing was verified when they scanned it."
                    : "Give them the member ID printed on their physical card. Until they have one they can't be scanned, checked in, or registered for an event."}
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`member-id-${signup.id}`}>Member ID</Label>
                  <Input
                    id={`member-id-${signup.id}`}
                    className="h-11 sm:h-9"
                    placeholder="M21060436E"
                    value={publicDigitalId}
                    onValueChange={setPublicDigitalId}
                    disabled={isPending}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor={`church-id-${signup.id}`}>Church ID</Label>
                  <Input
                    id={`church-id-${signup.id}`}
                    className="h-11 sm:h-9"
                    value={churchId}
                    onValueChange={setChurchId}
                    disabled={isPending}
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor={`group-${signup.id}`}>Group</Label>
                  <Select
                    items={[
                      { value: NO_GROUP, label: "No group yet" },
                      ...groupOptions,
                    ]}
                    value={groupId}
                    disabled={isPending}
                    onValueChange={(value) => setGroupId(String(value))}
                  >
                    <SelectTrigger
                      id={`group-${signup.id}`}
                      className="h-11 w-full sm:h-9"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_GROUP} className="min-h-11">
                        No group yet
                      </SelectItem>
                      {groupOptions.map((item) => (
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

                {canAssignRole ? (
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`role-${signup.id}`}>Role</Label>
                    <Select
                      items={ROLE_ITEMS}
                      value={role}
                      disabled={isPending}
                      onValueChange={(value) => setRole(value as AppRole)}
                    >
                      <SelectTrigger
                        id={`role-${signup.id}`}
                        className="h-11 w-full sm:h-9"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_ITEMS.map((item) => (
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
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  className="h-11 w-full sm:h-9"
                  disabled={isPending || publicDigitalId.trim().length === 0}
                  onClick={() => {
                    setApproveOpen(false)
                    run(() =>
                      approveSignup({
                        id: signup.id,
                        publicDigitalId: publicDigitalId.trim(),
                        churchId: churchId.trim(),
                        groupId: groupId === NO_GROUP ? null : groupId,
                        role,
                      })
                    )
                  }}
                >
                  Approve member
                </Button>
                <DialogClose
                  render={
                    <Button variant="outline" className="h-11 w-full sm:h-9" />
                  }
                >
                  Cancel
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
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
              Reject
            </AlertDialogTrigger>

            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reject this application?</AlertDialogTitle>
                <AlertDialogDescription className="text-pretty">
                  {fullName} won&rsquo;t become a member and won&rsquo;t be able
                  to sign in. Their details are kept so you can see what was
                  submitted, and so the same person can&rsquo;t quietly
                  re-apply.
                </AlertDialogDescription>
              </AlertDialogHeader>

              <AlertDialogFooter>
                <AlertDialogCancel disabled={isPending}>
                  Keep it pending
                </AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={isPending}
                  onClick={() => {
                    setRejectOpen(false)
                    run(() => rejectSignup({ id: signup.id }))
                  }}
                >
                  Reject
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </span>
      </TableCell>
    </TableRow>
  )
}
