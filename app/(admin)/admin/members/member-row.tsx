"use client"

import {
  useActionState,
  useCallback,
  useEffect,
  useId,
  useState,
  useTransition,
} from "react"
import { AlertCircle, Loader2, MoreHorizontal, Pencil } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
import { ROLE_LABELS, ROLE_RANK } from "@/lib/roles"
import type { AppRole, ProfileStatus } from "@/lib/types/database"

import { updateMember, type MemberActionResult } from "./actions"

/**
 * Shown in place of the member ID for a row that isn't a real member yet.
 * `active` is absent on purpose — those rows render their ID instead.
 */
const STATUS_BADGE: Record<
  Exclude<ProfileStatus, "active">,
  { label: string; variant: "warning" | "destructive" }
> = {
  pending: { label: "Pending approval", variant: "warning" },
  rejected: { label: "Rejected", variant: "destructive" },
}

/**
 * One row of the members table, with its edit controls.
 *
 * The split is deliberate. Role and group are single-field decisions, so their
 * <Select>s apply the moment they change — one tap at a desk instead of open
 * dialog, change, save, close. The contact fields are a form, so they live in a
 * dialog behind the row menu and save together.
 *
 * `canEditRole` and `canEditGroup` are decided on the server and mirror
 * guard_profile_privileges() in 0002_privilege_guards.sql: role is
 * super_admin-only and never your own row, group is admin and above. Hiding a
 * control is the third layer of that rule, after RLS and the trigger — so every
 * action here still shows whatever the database says when it disagrees.
 */

export type MemberListItem = {
  id: string
  /** Null while `status` is pending — staff assign it at approval (0003). */
  publicDigitalId: string | null
  /** Anything but `active` is shown as a badge instead of a member ID. */
  status: ProfileStatus
  firstName: string
  lastName: string
  mobileNumber: string | null
  email: string | null
  homeAddress: string | null
  role: AppRole
  groupId: string | null
  /** Pre-joined "21 — Belmont", or null when the member has no group. */
  groupLabel: string | null
}

export type GroupOption = {
  /** groups.id — what profiles.group_id stores. */
  value: string
  label: string
}

export type MemberRowProps = {
  member: MemberListItem
  /** Empty unless the viewer is an admin; the group Select is hidden otherwise. */
  groupOptions: readonly GroupOption[]
  canEditRole: boolean
  canEditGroup: boolean
}

/** Sentinel for "no group" — a Select item cannot carry null as its value. */
const NO_GROUP = "none"

const ROLE_ITEMS: readonly { value: AppRole; label: string }[] = (
  Object.keys(ROLE_LABELS) as AppRole[]
)
  .sort((a, b) => ROLE_RANK[a] - ROLE_RANK[b])
  .map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/** Staff roles read as one family; `member` is the unremarkable default. */
const ROLE_VARIANTS: Record<AppRole, "default" | "secondary" | "outline"> = {
  member: "outline",
  group_servant: "secondary",
  secretary: "secondary",
  deacon: "secondary",
  admin: "default",
  super_admin: "default",
}

export function MemberRow({
  member,
  groupOptions,
  canEditRole,
  canEditGroup,
}: MemberRowProps) {
  const [pending, startTransition] = useTransition()
  const [editOpen, setEditOpen] = useState(false)

  // Held locally so the Select shows the new value straight away. The server
  // action revalidates the page, but that round trip is long enough for a tap
  // to look like it did nothing — and a failure puts the old value back.
  const [role, setRole] = useState<AppRole>(member.role)
  const [groupId, setGroupId] = useState<string>(member.groupId ?? NO_GROUP)

  const closeEdit = useCallback(() => setEditOpen(false), [])

  const fullName = `${member.firstName} ${member.lastName}`.trim()

  function apply(
    run: () => Promise<MemberActionResult>,
    revert: () => void
  ): void {
    startTransition(async () => {
      const result = await run()

      if (result.ok) {
        toast.success(result.message)
      } else {
        revert()
        toast.error(result.message)
      }
    })
  }

  function changeRole(value: unknown) {
    if (typeof value !== "string" || !(value in ROLE_RANK)) return

    const next = value as AppRole
    if (next === role) return

    const previous = role
    setRole(next)

    apply(
      () => updateMember({ id: member.id, role: next }),
      () => setRole(previous)
    )
  }

  function changeGroup(value: unknown) {
    if (typeof value !== "string") return
    if (value === groupId) return

    const previous = groupId
    setGroupId(value)

    apply(
      () =>
        updateMember({
          id: member.id,
          groupId: value === NO_GROUP ? null : value,
        }),
      () => setGroupId(previous)
    )
  }

  const groupItems: GroupOption[] = [
    { value: NO_GROUP, label: "No group" },
    ...groupOptions,
  ]

  return (
    <TableRow>
      <TableCell className="py-3 font-medium">{fullName || "—"}</TableCell>

      {/*
        A member ID and a status badge share this cell because they answer the
        same question — "is this a real member?" — and a row can only ever show
        one of them: profiles_active_needs_digital_id guarantees an active
        member has an ID, and only a non-active row can be missing one.
      */}
      <TableCell className="py-3 font-mono text-xs">
        {member.status === "active" ? (
          (member.publicDigitalId ?? "—")
        ) : (
          <Badge variant={STATUS_BADGE[member.status].variant}>
            {STATUS_BADGE[member.status].label}
          </Badge>
        )}
      </TableCell>

      <TableCell className="py-3 whitespace-nowrap text-muted-foreground">
        {member.mobileNumber ?? "—"}
      </TableCell>

      <TableCell className="py-3 text-muted-foreground">
        <span className="block max-w-[14rem] truncate">
          {member.email ?? "—"}
        </span>
      </TableCell>

      <TableCell className="py-3">
        {canEditGroup ? (
          <Select
            items={groupItems}
            value={groupId}
            disabled={pending}
            onValueChange={changeGroup}
          >
            <SelectTrigger
              aria-label={`Group for ${fullName}`}
              className="min-h-11 w-full min-w-40 sm:min-h-9"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {groupItems.map((item) => (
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
        ) : (
          <span className="whitespace-nowrap text-muted-foreground">
            {member.groupLabel ?? "—"}
          </span>
        )}
      </TableCell>

      <TableCell className="py-3">
        {canEditRole ? (
          <Select
            items={ROLE_ITEMS}
            value={role}
            disabled={pending}
            onValueChange={changeRole}
          >
            <SelectTrigger
              aria-label={`Role for ${fullName}`}
              className="min-h-11 w-full min-w-36 sm:min-h-9"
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
        ) : (
          <Badge variant={ROLE_VARIANTS[role]}>{ROLE_LABELS[role]}</Badge>
        )}
      </TableCell>

      <TableCell className="py-3 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={pending}
            render={
              <Button
                variant="ghost"
                size="icon-lg"
                className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9"
                aria-label={`Actions for ${fullName}`}
              />
            }
          >
            {pending ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <MoreHorizontal aria-hidden="true" />
            )}
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end">
            <DropdownMenuItem
              className="min-h-11 px-2 sm:min-h-9"
              onClick={() => setEditOpen(true)}
            >
              <Pencil aria-hidden="true" />
              Edit details
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/*
          Controlled from here rather than nested in the menu: a menu item
          unmounts its own subtree as it closes, which would take the dialog
          with it before it ever opened.
        */}
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="max-h-[90vh] overflow-y-auto text-left sm:max-w-lg">
            <DialogHeader className="text-left">
              <DialogTitle>Edit {fullName || "member"}</DialogTitle>
              <DialogDescription className="text-pretty">
                Contact details only. Member ID, role, and group are changed
                elsewhere — the database restricts each of them to a different
                rank.
              </DialogDescription>
            </DialogHeader>

            {/*
              Mounted only while the dialog is open, so useActionState starts
              fresh each time and reopening never shows a stale error.
            */}
            <MemberDetailsForm member={member} onSaved={closeEdit} />
          </DialogContent>
        </Dialog>
      </TableCell>
    </TableRow>
  )
}

function readField(formData: FormData, name: string): string {
  const value = formData.get(name)
  return typeof value === "string" ? value : ""
}

/**
 * The contact-detail form.
 *
 * Native <form action={...}> with useActionState — `form` isn't in this shadcn
 * registry, so there is no react-hook-form here and the dialog still submits on
 * a slow connection. The action wrapper only reshapes FormData; every rule that
 * matters is re-checked in actions.ts and then again by Postgres.
 */
function MemberDetailsForm({
  member,
  onSaved,
}: {
  member: MemberListItem
  onSaved: () => void
}) {
  const fieldId = useId()

  const [state, formAction, pending] = useActionState(
    async (_previous: MemberActionResult | null, formData: FormData) =>
      updateMember({
        id: member.id,
        firstName: readField(formData, "firstName"),
        lastName: readField(formData, "lastName"),
        mobileNumber: readField(formData, "mobileNumber"),
        email: readField(formData, "email"),
        homeAddress: readField(formData, "homeAddress"),
      }),
    null
  )

  useEffect(() => {
    if (!state?.ok) return
    toast.success(state.message)
    onSaved()
  }, [state, onSaved])

  const id = (field: string) => `${fieldId}-${field}`

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("firstName")}>First name</Label>
          <Input
            id={id("firstName")}
            name="firstName"
            required
            maxLength={100}
            autoComplete="off"
            defaultValue={member.firstName}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={id("lastName")}>Last name</Label>
          <Input
            id={id("lastName")}
            name="lastName"
            required
            maxLength={100}
            autoComplete="off"
            defaultValue={member.lastName}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("mobileNumber")}>Mobile</Label>
        <Input
          id={id("mobileNumber")}
          name="mobileNumber"
          type="tel"
          inputMode="tel"
          maxLength={40}
          autoComplete="off"
          placeholder="0412 345 678"
          defaultValue={member.mobileNumber ?? ""}
        />
        <p className="text-xs text-muted-foreground">
          Saved as typed. The database derives the searchable form itself.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("email")}>Email</Label>
        <Input
          id={id("email")}
          name="email"
          type="email"
          inputMode="email"
          maxLength={255}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          defaultValue={member.email ?? ""}
        />
        <p className="text-xs text-muted-foreground">
          This is what a staff member signs in with, so it has to be theirs
          alone.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("homeAddress")}>Home address</Label>
        <textarea
          id={id("homeAddress")}
          name="homeAddress"
          rows={2}
          maxLength={500}
          defaultValue={member.homeAddress ?? ""}
          className="flex w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30"
        />
      </div>

      {state && !state.ok ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3"
        >
          <AlertCircle
            className="mt-0.5 size-4 shrink-0 text-destructive"
            aria-hidden="true"
          />
          <p className="text-sm text-destructive text-pretty">
            {state.message}
          </p>
        </div>
      ) : null}

      <DialogFooter className="sm:flex-row sm:justify-end">
        <DialogClose
          render={
            <Button type="button" variant="outline" className="h-11 sm:h-9" />
          }
          disabled={pending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" className="h-11 sm:h-9" disabled={pending}>
          {pending ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : null}
          Save changes
        </Button>
      </DialogFooter>
    </form>
  )
}
