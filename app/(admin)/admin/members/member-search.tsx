"use client"

import { useCallback, useEffect, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ROLE_LABELS, ROLE_RANK } from "@/lib/roles"
import type { AppRole } from "@/lib/types/database"

/**
 * Search and role filter for /admin/members.
 *
 * Both write to the URL rather than to component state: the page stays a Server
 * Component, a filtered view is shareable, and the browser Back button behaves.
 * The server re-validates and sanitises everything that lands here — nothing
 * this component puts in the querystring is trusted on the way back in.
 */

/**
 * Sentinel for "no role filter". A Select can't use "" as an item value without
 * looking like a placeholder, so the reset option carries a real value that is
 * translated back to null before it reaches the URL.
 */
const ALL = "all"

/** Long enough to swallow a burst of typing, short enough not to feel laggy. */
const SEARCH_DEBOUNCE_MS = 300

type FilterOption = {
  value: string
  label: string
}

/** Ascending rank, so the list reads member → super admin like PLAN.md §6. */
const ROLE_OPTIONS: readonly FilterOption[] = (
  Object.keys(ROLE_LABELS) as AppRole[]
)
  .sort((a, b) => ROLE_RANK[a] - ROLE_RANK[b])
  .map((role) => ({ value: role, label: ROLE_LABELS[role] }))

const ROLE_ITEMS: readonly FilterOption[] = [
  { value: ALL, label: "Any role" },
  ...ROLE_OPTIONS,
]

export function MemberSearch() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Depend on the string, not the object: it is stable by value, so the
  // debounce timer below is not torn down and restarted on every render.
  const currentQueryString = searchParams.toString()
  const urlSearch = searchParams.get("q") ?? ""

  const [search, setSearch] = useState(urlSearch)

  const roleValue = searchParams.get("role") ?? ALL
  const hasFilters = Boolean(urlSearch || searchParams.get("role"))

  const applyFilter = useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(currentQueryString)

      if (value) params.set(key, value)
      else params.delete(key)

      // Any filter change invalidates the current offset. Narrowing while
      // sitting on page 4 would otherwise land on an empty page that looks
      // exactly like "no results".
      params.delete("page")

      const queryString = params.toString()

      // replace(), not push(): a debounced search would otherwise stack one
      // history entry per pause in typing and make Back unusable.
      router.replace(queryString ? `${pathname}?${queryString}` : pathname, {
        scroll: false,
      })
    },
    [currentQueryString, pathname, router]
  )

  useEffect(() => {
    // Already in the URL — either nothing was typed, or the replace landed.
    if (search === urlSearch) return

    const timer = setTimeout(() => {
      applyFilter("q", search || null)
    }, SEARCH_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [applyFilter, search, urlSearch])

  const clearFilters = useCallback(() => {
    setSearch("")
    router.replace(pathname, { scroll: false })
  }, [pathname, router])

  return (
    <section
      aria-label="Find a member"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="member-q">Search</Label>
          <Input
            id="member-q"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Name, member ID, or mobile"
            value={search}
            onValueChange={setSearch}
            className="min-h-11"
          />
          <p className="text-xs text-muted-foreground">
            A phone number matches in any format — 0412 345 678 and
            +61&nbsp;412&nbsp;345&nbsp;678 find the same person.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="member-role">Role</Label>
          <Select
            items={ROLE_ITEMS}
            value={roleValue}
            onValueChange={(value) =>
              applyFilter(
                "role",
                typeof value === "string" && value !== ALL ? value : null
              )
            }
          >
            <SelectTrigger id="member-role" className="min-h-11 w-full">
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
      </div>

      {hasFilters ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={clearFilters}
            className="min-h-11 px-3"
          >
            <X aria-hidden="true" />
            Clear filters
          </Button>
        </div>
      ) : null}
    </section>
  )
}
