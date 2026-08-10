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

export type FilterOption = {
  value: string
  label: string
}

export type RegistrationFiltersProps = {
  /** events the viewer can see — already RLS-scoped by the server. */
  events: readonly FilterOption[]
  groups: readonly FilterOption[]
}

/**
 * Sentinel for "no filter". A Select can't use "" as an item value without
 * looking like a cleared/placeholder state, so the reset option carries a real
 * value that is translated back to null before it reaches the URL.
 */
const ALL = "all"

/** Long enough to swallow a burst of typing, short enough not to feel laggy. */
const SEARCH_DEBOUNCE_MS = 300

const PAYMENT_OPTIONS: readonly FilterOption[] = [
  { value: "unpaid", label: "Unpaid" },
  { value: "pending_verification", label: "Pending verification" },
  { value: "paid", label: "Paid" },
  { value: "waived", label: "Waived" },
]

/** The Select hands back whatever it holds; only a real, non-sentinel string is a filter. */
function toFilterValue(value: unknown): string | null {
  if (typeof value !== "string") return null
  return value === ALL ? null : value
}

/**
 * Filter controls for /admin/registrations.
 *
 * Every control writes to the URL rather than to component state, which keeps
 * the page itself a Server Component, makes a filtered view shareable, and
 * means the CSV export can be a plain link carrying the same querystring.
 */
export function RegistrationFilters({
  events,
  groups,
}: RegistrationFiltersProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Depend on the string, not the object: it is stable by value, so the
  // debounce timer below is not torn down and restarted on every render.
  const currentQueryString = searchParams.toString()
  const urlSearch = searchParams.get("q") ?? ""

  const [search, setSearch] = useState(urlSearch)

  const eventValue = searchParams.get("event") ?? ALL
  const paymentValue = searchParams.get("payment") ?? ALL
  const groupValue = searchParams.get("group") ?? ALL

  const hasFilters = Boolean(
    searchParams.get("event") ||
      searchParams.get("payment") ||
      searchParams.get("group") ||
      urlSearch
  )

  const applyFilter = useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(currentQueryString)

      if (value) params.set(key, value)
      else params.delete(key)

      // Any filter change invalidates the current offset. Narrowing to one
      // group while sitting on page 7 would otherwise land on an empty page
      // that looks like "no results".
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
    // Already in the URL — either nothing was typed, or the push already landed.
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

  const eventItems: FilterOption[] = [
    { value: ALL, label: "All events" },
    ...events,
  ]
  const paymentItems: FilterOption[] = [
    { value: ALL, label: "Any payment status" },
    ...PAYMENT_OPTIONS,
  ]
  const groupItems: FilterOption[] = [
    { value: ALL, label: "All groups" },
    ...groups,
  ]

  return (
    <section
      aria-label="Filter registrations"
      className="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filter-q">Search</Label>
          <Input
            id="filter-q"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Name or member ID"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-h-11"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filter-event">Event</Label>
          <Select
            items={eventItems}
            value={eventValue}
            onValueChange={(value) =>
              applyFilter("event", toFilterValue(value))
            }
          >
            <SelectTrigger id="filter-event" className="min-h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {eventItems.map((item) => (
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

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filter-payment">Payment</Label>
          <Select
            items={paymentItems}
            value={paymentValue}
            onValueChange={(value) =>
              applyFilter("payment", toFilterValue(value))
            }
          >
            <SelectTrigger id="filter-payment" className="min-h-11 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {paymentItems.map((item) => (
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

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="filter-group">Group</Label>
          <Select
            items={groupItems}
            value={groupValue}
            onValueChange={(value) =>
              applyFilter("group", toFilterValue(value))
            }
          >
            <SelectTrigger id="filter-group" className="min-h-11 w-full">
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
