"use client"

import {
  useActionState,
  useCallback,
  useEffect,
  useId,
  useState,
  useTransition,
} from "react"
import {
  AlertCircle,
  DoorClosed,
  DoorOpen,
  Loader2,
  Pencil,
  Plus,
  TriangleAlert,
} from "lucide-react"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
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
import type { EventStatus } from "@/lib/types/database"
import { cn } from "@/lib/utils"

import {
  createEvent,
  setEventStatus,
  updateEvent,
  type EventFormField,
  type EventFormState,
} from "./actions"
import { useOrigin } from "./event-qr"

/**
 * Create / edit dialog for an event.
 *
 * One component covers both: the only differences are the copy, which action
 * runs, and a hidden id. Native <form action={serverAction}> with
 * useActionState — `form` isn't in this shadcn registry, so there is no
 * react-hook-form here and the dialog still works with a slow connection.
 */

const INITIAL_STATE: EventFormState = { status: "idle" }

/**
 * Preview-only mirror of the server's slugify().
 *
 * It has to be duplicated: actions.ts is a "use server" module and may only
 * export async functions, and exporting it from this "use client" module would
 * give the server a client reference rather than the function. Keep the two in
 * step — but note that only the preview text is at stake, because the server
 * derives and validates the real slug itself.
 */
const COMBINING_MARKS = /[̀-ͯ]/g

function slugifyPreview(value: string): string {
  return value
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "")
}

/** The columns the form edits. Status is changed separately, from the table. */
export type EventFormValues = {
  id: string
  name: string
  description: string | null
  event_date: string | null
  location: string | null
  registration_fee: number
  registration_slug: string
}

export type EventFormDialogProps = {
  /** Omit to create; pass a row to edit it. */
  event?: EventFormValues
  triggerLabel?: string
  triggerVariant?: "default" | "outline" | "secondary" | "ghost"
  triggerClassName?: string
}

export function EventFormDialog({
  event,
  triggerLabel,
  triggerVariant,
  triggerClassName,
}: EventFormDialogProps) {
  const [open, setOpen] = useState(false)
  const editing = Boolean(event)

  // Stable so the success effect in the body doesn't re-fire on every render.
  const close = useCallback(() => setOpen(false), [])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            variant={triggerVariant ?? (editing ? "outline" : "default")}
            className={cn("h-9", triggerClassName)}
          />
        }
      >
        {editing ? (
          <Pencil aria-hidden="true" />
        ) : (
          <Plus aria-hidden="true" />
        )}
        {triggerLabel ?? (editing ? "Edit" : "New event")}
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit event" : "New event"}</DialogTitle>
          <DialogDescription className="text-pretty">
            {editing
              ? "Changes apply immediately. Editing the link changes the URL behind the printed QR code, so reprint it if you do."
              : "New events start as a draft. Open registration from the events table when you're ready for people to scan the QR code."}
          </DialogDescription>
        </DialogHeader>

        {/*
          Mounted only while the dialog is open, so useActionState starts fresh
          each time — reopening after an error doesn't show the stale message.
        */}
        <EventFormFields event={event} onSaved={close} />
      </DialogContent>
    </Dialog>
  )
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="text-xs text-destructive">
      {message}
    </p>
  )
}

function EventFormFields({
  event,
  onSaved,
}: {
  event?: EventFormValues
  onSaved: () => void
}) {
  const [state, formAction, pending] = useActionState(
    event ? updateEvent : createEvent,
    INITIAL_STATE
  )

  const [name, setName] = useState(event?.name ?? "")
  const [slug, setSlug] = useState(event?.registration_slug ?? "")

  // Same rule as the QR component: never read window during render.
  const origin = useOrigin()

  const fieldId = useId()
  const id = (field: EventFormField | "id") => `${fieldId}-${field}`
  const errorId = (field: EventFormField) => `${fieldId}-${field}-error`
  const errorFor = (field: EventFormField) => state.fieldErrors?.[field]

  useEffect(() => {
    if (state.status !== "success") return
    toast.success(state.message ?? "Saved.")
    onSaved()
  }, [state, onSaved])

  const previewSlug = slug.trim() || slugifyPreview(name)

  const describedBy = (field: EventFormField, extra?: string) => {
    const parts = [errorFor(field) ? errorId(field) : null, extra].filter(
      Boolean
    )
    return parts.length > 0 ? parts.join(" ") : undefined
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {event ? <input type="hidden" name="id" value={event.id} /> : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("name")}>Event name</Label>
        <Input
          id={id("name")}
          name="name"
          required
          maxLength={200}
          placeholder="Summer Convention 2026"
          value={name}
          onValueChange={setName}
          aria-invalid={errorFor("name") ? true : undefined}
          aria-describedby={describedBy("name")}
        />
        <FieldError id={errorId("name")} message={errorFor("name")} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("registrationSlug")}>Registration link</Label>
        <Input
          id={id("registrationSlug")}
          name="registrationSlug"
          maxLength={120}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Leave blank to use the name"
          value={slug}
          onValueChange={setSlug}
          aria-invalid={errorFor("registrationSlug") ? true : undefined}
          aria-describedby={describedBy(
            "registrationSlug",
            `${fieldId}-slug-preview`
          )}
        />
        <p
          id={`${fieldId}-slug-preview`}
          className="text-xs break-all text-muted-foreground"
        >
          {previewSlug ? (
            <>
              Public page:{" "}
              <span className="font-medium text-foreground">
                {origin}/register/{previewSlug}
              </span>
            </>
          ) : (
            "Lowercase letters, numbers and hyphens. Leave it blank and it's built from the name."
          )}
        </p>
        <FieldError
          id={errorId("registrationSlug")}
          message={errorFor("registrationSlug")}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("description")}>Description</Label>
        <textarea
          id={id("description")}
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={event?.description ?? ""}
          placeholder="Shown on the public registration page. Optional."
          className="flex w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30"
          aria-invalid={errorFor("description") ? true : undefined}
          aria-describedby={describedBy("description")}
        />
        <FieldError
          id={errorId("description")}
          message={errorFor("description")}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("eventDate")}>Date</Label>
          <Input
            id={id("eventDate")}
            name="eventDate"
            type="date"
            defaultValue={event?.event_date ?? ""}
            aria-invalid={errorFor("eventDate") ? true : undefined}
            aria-describedby={describedBy("eventDate")}
          />
          <FieldError
            id={errorId("eventDate")}
            message={errorFor("eventDate")}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor={id("registrationFee")}>Fee (AUD)</Label>
          <Input
            id={id("registrationFee")}
            name="registrationFee"
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            placeholder="0.00"
            defaultValue={event ? String(event.registration_fee) : ""}
            aria-invalid={errorFor("registrationFee") ? true : undefined}
            aria-describedby={describedBy("registrationFee")}
          />
          <FieldError
            id={errorId("registrationFee")}
            message={errorFor("registrationFee")}
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("location")}>Location</Label>
        <Input
          id={id("location")}
          name="location"
          maxLength={200}
          placeholder="MCGI WA Chapel, Perth"
          defaultValue={event?.location ?? ""}
          aria-invalid={errorFor("location") ? true : undefined}
          aria-describedby={describedBy("location")}
        />
        <FieldError id={errorId("location")} message={errorFor("location")} />
      </div>

      {state.status === "error" && state.message ? (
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
          render={<Button type="button" variant="outline" className="h-11 sm:h-9" />}
          disabled={pending}
        >
          Cancel
        </DialogClose>
        <Button type="submit" className="h-11 sm:h-9" disabled={pending}>
          {pending ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : null}
          {event ? "Save changes" : "Create event"}
        </Button>
      </DialogFooter>
    </form>
  )
}

export type EventStatusActionsProps = {
  eventId: string
  eventName: string
  status: EventStatus
}

/**
 * The open/close switch for one event.
 *
 * It lives beside the edit dialog rather than in its own file because it is the
 * other half of the same job — editing an event — and the two are always
 * rendered together in the table's action cell.
 *
 * Deliberately plain buttons instead of a status dropdown: the useful
 * transitions are few, a menu that has to open an AlertDialog fights its own
 * dismissal, and a 44px button is a far better tap target on a phone at a
 * venue. draft → open and closed → open apply straight away; open → closed
 * asks first, because it is the one that breaks a link people have already
 * scanned.
 */
export function EventStatusActions({
  eventId,
  eventName,
  status,
}: EventStatusActionsProps) {
  const [pending, startTransition] = useTransition()
  const [confirmOpen, setConfirmOpen] = useState(false)

  function apply(next: EventStatus) {
    startTransition(async () => {
      const result = await setEventStatus(eventId, next)

      if (result.ok) {
        toast.success(result.message)
      } else {
        toast.error(result.error)
      }

      setConfirmOpen(false)
    })
  }

  if (status === "open") {
    return (
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogTrigger
          render={<Button variant="outline" className="h-9" />}
          disabled={pending}
        >
          {pending ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <DoorClosed aria-hidden="true" />
          )}
          Close
        </AlertDialogTrigger>

        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <TriangleAlert aria-hidden="true" />
            </AlertDialogMedia>
            <AlertDialogTitle>
              Close registration for {eventName}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-pretty">
              The public registration page stops working the moment you close
              it. Anyone who scans the printed QR code will see a &ldquo;page
              not found&rdquo; instead of the form, and staff can no longer
              register people from their phones. You can reopen it at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Keep it open</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={() => apply("closed")}
            >
              {pending ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : null}
              Close registration
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    )
  }

  return (
    <Button
      variant={status === "draft" ? "default" : "outline"}
      className="h-9"
      disabled={pending}
      onClick={() => apply("open")}
    >
      {pending ? (
        <Loader2 className="animate-spin" aria-hidden="true" />
      ) : (
        <DoorOpen aria-hidden="true" />
      )}
      {status === "draft" ? "Open" : "Reopen"}
    </Button>
  )
}
