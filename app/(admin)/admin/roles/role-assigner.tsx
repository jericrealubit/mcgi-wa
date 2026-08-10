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
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { TableCell, TableRow } from "@/components/ui/table"
import { ROLE_LABELS, ROLE_RANK } from "@/lib/roles"
import type { AppRole } from "@/lib/types/database"

import { setMemberRole } from "./actions"

/**
 * What each role actually lets a person do, in the words a super admin would
 * use to explain it out loud.
 *
 * This copy is the point of the screen. Everywhere else "Admin" is a label in
 * a dropdown; here it has to say that the click grants org-wide reach over
 * every member and every event, before the click happens.
 */
const ROLE_CONSEQUENCE: Record<AppRole, string> = {
  member:
    "no staff access at all. They lose these admin screens immediately and can only be registered by someone else.",
  group_servant:
    "the ability to register and check in members of their own group — but not to sign off on payments.",
  secretary:
    "everything a group servant can do for their own group, plus confirming and reversing payments.",
  deacon:
    "secretary powers across every group assigned to them below. Until a group is assigned they can see nothing at all.",
  admin:
    "org-wide access to every member, every event, and every registration, in every group.",
  super_admin:
    "everything an admin can do, plus this screen — they can hand out and take back any role, including yours.",
}

/** The ladder, lowest first, so the select reads the way the roles are ranked. */
const ROLE_OPTIONS: readonly { value: AppRole; label: string }[] = (
  Object.keys(ROLE_RANK) as AppRole[]
)
  .sort((a, b) => ROLE_RANK[a] - ROLE_RANK[b])
  .map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/** The Select hands back `unknown`; only one of the six roles is actionable. */
function toRole(value: unknown): AppRole | null {
  if (typeof value !== "string") return null
  return value in ROLE_RANK ? (value as AppRole) : null
}

export type RoleAssignerProps = {
  profileId: string
  memberName: string
  publicDigitalId: string
  /** Preformatted by the server — "Group 12" or null when unassigned. */
  groupLabel: string | null
  currentRole: AppRole
  /**
   * The signed-in super admin's own row. The database refuses a self-edit
   * (`cannot_change_own_role`), so the select is replaced rather than
   * disabled — offering a control that can only ever fail is worse than
   * offering none.
   */
  isSelf: boolean
}

/**
 * One member row in the staff table, with its role control.
 *
 * Client only because of the select and its confirmation step; every cell
 * beside it is text the server already rendered.
 */
export function RoleAssigner({
  profileId,
  memberName,
  publicDigitalId,
  groupLabel,
  currentRole,
  isSelf,
}: RoleAssignerProps) {
  const [isPending, startTransition] = useTransition()

  /**
   * The role the select was moved to and the dialog is asking about. Null
   * means no pending change — the select itself stays pinned to `currentRole`
   * until the server confirms, so cancelling leaves the row exactly as the
   * server rendered it.
   */
  const [pendingRole, setPendingRole] = useState<AppRole | null>(null)

  const clearsAssignments = currentRole === "deacon" && pendingRole !== "deacon"
  const isDemotion =
    pendingRole !== null && ROLE_RANK[pendingRole] < ROLE_RANK[currentRole]

  function confirmChange() {
    const nextRole = pendingRole
    if (!nextRole) return

    setPendingRole(null)

    startTransition(async () => {
      const result = await setMemberRole({ profileId, role: nextRole })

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
        {groupLabel ?? "—"}
      </TableCell>

      <TableCell className="py-3">
        <Badge variant={currentRole === "member" ? "outline" : "secondary"}>
          {ROLE_LABELS[currentRole]}
        </Badge>
      </TableCell>

      <TableCell className="py-3">
        {isSelf ? (
          <span className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">You</span>
            <span className="text-xs text-muted-foreground">
              Ask another super admin
            </span>
          </span>
        ) : (
          <>
            <Select
              items={ROLE_OPTIONS}
              value={currentRole}
              disabled={isPending}
              onValueChange={(value) => {
                const nextRole = toRole(value)
                // Re-picking the role they already hold is a no-op, not a
                // change worth a confirmation dialog.
                if (!nextRole || nextRole === currentRole) return
                setPendingRole(nextRole)
              }}
            >
              <SelectTrigger
                aria-label={`Role for ${memberName}`}
                className="min-h-11 w-full min-w-40 sm:min-h-9"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLE_OPTIONS.map((option) => (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                    className="min-h-11"
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/*
              Opened by the select, not by a trigger button: the dialog IS the
              commit step. Nothing is written until the button in it is pressed.
            */}
            <AlertDialog
              open={pendingRole !== null}
              onOpenChange={(open) => {
                if (!open) setPendingRole(null)
              }}
            >
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {pendingRole
                      ? `Change ${memberName} from ${ROLE_LABELS[currentRole]} to ${ROLE_LABELS[pendingRole]}?`
                      : "Change this member's role?"}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {pendingRole ? (
                      <>
                        {memberName} ({publicDigitalId}) is {ROLE_LABELS[
                          currentRole
                        ].toLowerCase()}
                        {groupLabel ? ` in ${groupLabel}` : ""}. As{" "}
                        {ROLE_LABELS[pendingRole].toLowerCase()} they will have{" "}
                        {ROLE_CONSEQUENCE[pendingRole]} This takes effect
                        immediately.
                        {clearsAssignments
                          ? " The groups they oversee as a deacon will also be cleared, so re-promoting them later starts from nothing."
                          : ""}
                      </>
                    ) : null}
                  </AlertDialogDescription>
                </AlertDialogHeader>

                <AlertDialogFooter>
                  <AlertDialogCancel disabled={isPending}>
                    Keep as is
                  </AlertDialogCancel>
                  <AlertDialogAction
                    variant={isDemotion ? "destructive" : "default"}
                    disabled={isPending}
                    onClick={confirmChange}
                  >
                    {pendingRole
                      ? `Make ${ROLE_LABELS[pendingRole].toLowerCase()}`
                      : "Change role"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </TableCell>
    </TableRow>
  )
}
