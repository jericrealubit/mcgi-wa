"use client"

import { useState, useTransition } from "react"
import { AlertTriangle, Plus, X } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

import {
  assignDeaconGroup,
  removeDeaconGroup,
  type RoleActionResult,
} from "./actions"

export type GroupOption = {
  id: string
  /** Preformatted by the server — "Group 12 — Perth North". */
  label: string
}

export type DeaconSummary = {
  id: string
  name: string
  publicDigitalId: string
  /** groups.id values this deacon currently oversees. */
  groupIds: readonly string[]
}

export type DeaconGroupsProps = {
  deacons: readonly DeaconSummary[]
  /** Every group, in display order. Each card filters out what it already has. */
  groups: readonly GroupOption[]
}

/**
 * Deacon → group assignments.
 *
 * `oversees_group()` (0001_init.sql) resolves a deacon's entire visibility
 * from the `deacon_groups` rows below: with none, the function returns false
 * for every group and the deacon sees an empty admin — no members, no
 * registrations, no payments, and no error explaining why. That silent failure
 * is the reason each card carries a warning rather than just an empty list.
 */
export function DeaconGroups({ deacons, groups }: DeaconGroupsProps) {
  return (
    <ul className="grid gap-4 lg:grid-cols-2">
      {deacons.map((deacon) => (
        <DeaconCard key={deacon.id} deacon={deacon} groups={groups} />
      ))}
    </ul>
  )
}

function DeaconCard({
  deacon,
  groups,
}: {
  deacon: DeaconSummary
  groups: readonly GroupOption[]
}) {
  const [isPending, startTransition] = useTransition()
  const [selectedGroupId, setSelectedGroupId] = useState("")

  const assigned = groups.filter((group) => deacon.groupIds.includes(group.id))
  const available = groups.filter((group) => !deacon.groupIds.includes(group.id))

  function run(action: () => Promise<RoleActionResult>) {
    startTransition(async () => {
      const result = await action()

      if (result.ok) toast.success(result.message)
      else toast.error(result.message)
    })
  }

  return (
    <li className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{deacon.name}</p>
          <p className="text-xs text-muted-foreground">
            {deacon.publicDigitalId}
          </p>
        </div>
        <Badge variant={assigned.length === 0 ? "warning" : "secondary"}>
          {assigned.length === 1 ? "1 group" : `${assigned.length} groups`}
        </Badge>
      </div>

      {assigned.length === 0 ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-pretty"
        >
          {/* Amber matches the Badge `warning` variant — same palette, no new token. */}
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <span>
            {deacon.name} oversees no groups, so every admin screen looks empty
            to them — no members, no registrations, no payments, and no
            explanation. Assign at least one group below.
          </span>
        </p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {assigned.map((group) => (
            <li key={group.id}>
              <span className="inline-flex items-center gap-1 rounded-lg border bg-background py-1 pr-1 pl-2.5 text-sm">
                {group.label}
                {/*
                  A direct button, not a confirmation dialog: removing one
                  group narrows what a deacon can see rather than granting
                  anything, the card immediately says so, and the control that
                  puts it back is inches away. The role select above is the
                  irreversible-feeling action, and that one asks.
                */}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={isPending}
                  aria-label={`Remove ${group.label} from ${deacon.name}`}
                  className="size-8"
                  onClick={() =>
                    run(() =>
                      removeDeaconGroup({
                        deaconId: deacon.id,
                        groupId: group.id,
                      })
                    )
                  }
                >
                  <X aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {available.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {groups.length === 0
            ? "No groups exist yet."
            : "This deacon already oversees every group."}
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-48 flex-1 flex-col gap-1.5">
            <label
              htmlFor={`add-group-${deacon.id}`}
              className="text-sm font-medium"
            >
              Add a group
            </label>
            {/*
              A native <select>, matching the event filter on /admin/payments:
              it is the control a phone renders best, and this list is a plain
              one-of-many pick with no search or multi-select behaviour.
            */}
            <select
              id={`add-group-${deacon.id}`}
              value={selectedGroupId}
              disabled={isPending}
              onChange={(event) => setSelectedGroupId(event.target.value)}
              className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 sm:h-9 dark:bg-input/30"
            >
              <option value="">Choose a group…</option>
              {available.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.label}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={isPending || selectedGroupId === ""}
            className="min-h-11 sm:min-h-9"
            onClick={() => {
              const groupId = selectedGroupId
              if (!groupId) return

              setSelectedGroupId("")
              run(() => assignDeaconGroup({ deaconId: deacon.id, groupId }))
            }}
          >
            <Plus aria-hidden="true" />
            Assign
          </Button>
        </div>
      )}
    </li>
  )
}
