import Link from "next/link"

import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { StatCard } from "@/components/admin/stat-card"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { describePostgresError } from "@/lib/admin-errors"
import { requireStaff } from "@/lib/auth"
import { normalizeMobile } from "@/lib/mobile"
import { ROLE_LABELS, ROLE_RANK, isAdmin, isSuperAdmin } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { AppRole, GroupRow, ProfileRow } from "@/lib/types/database"

import { MemberRow, type GroupOption, type MemberListItem } from "./member-row"
import { MemberSearch } from "./member-search"

// Per-viewer data behind RLS: a group servant and an admin get different rows
// from the same query, so a cached copy would show one of them the other's.
export const dynamic = "force-dynamic"

export const metadata = { title: "Members" }

/** Rows per page — enough that a group rarely paginates, still fast on a phone. */
const PAGE_SIZE = 50

const COLUMN_COUNT = 7

/** Longest `?q=` we will build an ilike pattern from. */
const SEARCH_MAX_LENGTH = 40

/** Highest `?page=` we will honour — past this it is a crawler, not a person. */
const MAX_PAGE = 1000

/** PostgREST's "requested range not satisfiable" — a `?page=` past the end. */
const RANGE_ERROR_CODE = "PGRST103"

/**
 * Everything PostgREST reads as syntax inside an `or(...)` list — above all `,`
 * and `)`, which end a filter and the group — plus the `%` and `_` LIKE
 * wildcards. A strict allow-list, so a search box can never widen its own
 * query and we don't have to track PostgREST's reserved set. `+` survives
 * because people paste `+61...` phone numbers in.
 */
const SEARCH_DISALLOWED = /[^A-Za-z0-9 .'+-]/g

/**
 * Named explicitly so a column added to `profiles` later does not silently
 * start flowing into the admin UI.
 *
 * The `!profiles_group_id_fkey` is required, not decoration. There are two
 * paths from profiles to groups — the direct FK on profiles.group_id, and the
 * many-to-many through deacon_groups — so a bare `groups(...)` is ambiguous
 * and PostgREST refuses the whole query with PGRST201 rather than guessing.
 * The screen then renders an error and no rows at all. Naming the constraint
 * picks the to-one relation.
 */
const MEMBER_COLUMNS =
  "id, public_digital_id, status, first_name, last_name, mobile_number, email, home_address, role, group_id, groups!profiles_group_id_fkey(group_number, group_name)"

type MemberRecord = Pick<
  ProfileRow,
  | "id"
  | "public_digital_id"
  | "status"
  | "first_name"
  | "last_name"
  | "mobile_number"
  | "email"
  | "home_address"
  | "role"
  | "group_id"
> & {
  /** null when the member has no group, or their group is out of RLS scope. */
  groups: Pick<GroupRow, "group_number" | "group_name"> | null
}

type GroupRecord = Pick<GroupRow, "id" | "group_number" | "group_name">

function firstValue(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw
}

function parseSearch(raw: string | string[] | undefined): string {
  return (firstValue(raw) ?? "")
    .replace(SEARCH_DISALLOWED, "")
    .trim()
    .slice(0, SEARCH_MAX_LENGTH)
}

/**
 * An unrecognised `?role=` is ignored rather than passed on: PostgREST would
 * reject an invalid enum literal with a 400 and blank the whole screen over a
 * typo in a URL anybody can edit.
 */
function parseRole(raw: string | string[] | undefined): AppRole | null {
  const value = firstValue(raw)
  if (!value) return null
  return value in ROLE_RANK ? (value as AppRole) : null
}

function parsePage(raw: string | string[] | undefined): number {
  const value = Number(firstValue(raw))
  if (!Number.isInteger(value) || value < 1 || value > MAX_PAGE) return 1
  return value
}

function membersHref(q: string, role: AppRole | null, page: number): string {
  const params = new URLSearchParams()

  if (q) params.set("q", q)
  if (role) params.set("role", role)
  // Page 1 is the default; leaving it out keeps a shared link tidy.
  if (page > 1) params.set("page", String(page))

  const query = params.toString()
  return query ? `/admin/members?${query}` : "/admin/members"
}

/** What the viewer's role means for the rows they are about to see. */
function describeScope(role: AppRole): string {
  if (isAdmin(role)) {
    return "Every member on the books. Search by name, member ID, or mobile number."
  }
  if (role === "deacon") {
    return "Everyone in the groups you oversee. Search by name, member ID, or mobile number."
  }
  return "Everyone in your group. Search by name, member ID, or mobile number."
}

function toMemberItem(row: MemberRecord): MemberListItem {
  return {
    id: row.id,
    publicDigitalId: row.public_digital_id,
    status: row.status,
    firstName: row.first_name,
    lastName: row.last_name,
    mobileNumber: row.mobile_number,
    email: row.email,
    homeAddress: row.home_address,
    role: row.role,
    groupId: row.group_id,
    groupLabel: row.groups
      ? `${row.groups.group_number} — ${row.groups.group_name}`
      : null,
  }
}

export default async function MembersPage({
  searchParams,
}: PageProps<"/admin/members">) {
  // Any staff role. Which members they can then see is not decided here — see
  // the query comment below.
  const { profile: viewer } = await requireStaff()

  const sp = await searchParams
  const q = parseSearch(sp.q)
  const role = parseRole(sp.role)
  const page = parsePage(sp.page)

  // Mirrors guard_profile_privileges() in 0002_privilege_guards.sql: group_id
  // is admin-and-above, role is super_admin-and-never-your-own-row. The
  // per-row half of that second rule is applied in the map below.
  const canEditGroup = isAdmin(viewer.role)
  const canEditRole = isSuperAdmin(viewer.role)

  // Anon-key client (PLAN.md §8.3). There is deliberately NO group predicate
  // in this query: the "staff reads scoped profiles" policy already restricts
  // rows with oversees_group(group_id), so a group servant gets their group, a
  // deacon gets the groups they oversee, and an admin gets everyone — from
  // this exact same statement. Adding a filter here would duplicate the policy
  // and silently disagree with it the moment the policy changes.
  const supabase = await createClient()

  let query = supabase
    .from("profiles")
    .select(MEMBER_COLUMNS, { count: "exact" })

  if (role) query = query.eq("role", role)

  if (q) {
    // `q` is sanitised above, so nothing here can escape the or(...) list.
    const pattern = `%${q}%`
    const clauses = [
      `first_name.ilike.${pattern}`,
      `last_name.ilike.${pattern}`,
      `public_digital_id.ilike.${pattern}`,
    ]

    // A phone number typed in any local format normalises to the same digits
    // the trigger stored, so pasting "0412 345 678" or "+61 412 345 678" finds
    // the same member. normalizeMobile() returns null for anything too short to
    // be a number, which keeps a member ID from stray-matching a mobile.
    const mobile = normalizeMobile(q)
    if (mobile) clauses.push(`mobile_normalized.ilike.%${mobile}%`)

    query = query.or(clauses.join(","))
  }

  const from = (page - 1) * PAGE_SIZE

  const [rowsResult, groupsResult] = await Promise.all([
    query
      // `id` breaks ties: without it two members with the same name can swap
      // places between pages and one of them is never shown.
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1)
      .returns<MemberRecord[]>(),
    // Only an admin can move anyone, so nobody else needs the option list.
    canEditGroup
      ? supabase
          .from("groups")
          .select("id, group_number, group_name")
          .order("group_number", { ascending: true })
          .returns<GroupRecord[]>()
      : null,
  ])

  const rows = rowsResult.data ?? []
  const total = rowsResult.count ?? 0

  // A page past the end is a bad URL, not a failure worth an alert — it falls
  // through to the empty state below.
  const outOfRange = rowsResult.error?.code === RANGE_ERROR_CODE
  const loadError =
    rowsResult.error && !outOfRange
      ? describePostgresError(rowsResult.error)
      : null

  const groupOptions: GroupOption[] = (groupsResult?.data ?? []).map(
    (group) => ({
      value: group.id,
      label: `${group.group_number} — ${group.group_name}`,
    })
  )

  const filtered = Boolean(q || role)
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const rangeStart = rows.length === 0 ? 0 : from + 1
  const rangeEnd = from + rows.length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Members" description={describeScope(viewer.role)} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={filtered ? "Matching members" : "Members you can see"}
          value={loadError ? null : total}
          hint={
            loadError
              ? "Couldn't load"
              : filtered
                ? role
                  ? `Filtered to ${ROLE_LABELS[role].toLowerCase()}`
                  : "Filtered by search"
                : undefined
          }
        />
      </div>

      <MemberSearch />

      {loadError ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {loadError}
        </p>
      ) : null}

      {/* Table renders its own overflow-x-auto container, so the columns scroll
          inside the card instead of pushing the page sideways on a phone. */}
      <div className="rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Member ID</TableHead>
              <TableHead>Mobile</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Group</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <DataTableEmpty
                colSpan={COLUMN_COUNT}
                title={
                  filtered || outOfRange
                    ? "No members match"
                    : "No members here yet"
                }
                description={
                  filtered || outOfRange
                    ? "Nothing matches what you searched for. Try part of a surname, a member ID, or clear the filters."
                    : "Members appear here once they have been added to a group you oversee."
                }
              >
                {filtered || outOfRange ? (
                  <Button
                    variant="outline"
                    className="min-h-11 px-4"
                    render={<Link href="/admin/members" />}
                  >
                    Clear filters
                  </Button>
                ) : null}
              </DataTableEmpty>
            ) : (
              rows.map((row) => (
                <MemberRow
                  key={row.id}
                  member={toMemberItem(row)}
                  groupOptions={groupOptions}
                  // The trigger refuses a super admin changing their own role,
                  // so the control is not offered on their own row either.
                  canEditRole={canEditRole && row.id !== viewer.id}
                  canEditGroup={canEditGroup}
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {total > 0 ? (
        <nav
          aria-label="Members pagination"
          className="flex flex-col items-center justify-between gap-3 sm:flex-row"
        >
          <p className="text-sm text-muted-foreground" aria-live="polite">
            Showing {rangeStart}&ndash;{rangeEnd} of {total}
          </p>

          {pageCount > 1 ? (
            <div className="flex items-center gap-2">
              {page > 1 ? (
                <Button
                  variant="outline"
                  className="min-h-11 px-4"
                  render={<Link href={membersHref(q, role, page - 1)} />}
                >
                  Previous
                </Button>
              ) : (
                <Button variant="outline" className="min-h-11 px-4" disabled>
                  Previous
                </Button>
              )}

              <span className="text-sm text-muted-foreground tabular-nums">
                Page {page} of {pageCount}
              </span>

              {page < pageCount ? (
                <Button
                  variant="outline"
                  className="min-h-11 px-4"
                  render={<Link href={membersHref(q, role, page + 1)} />}
                >
                  Next
                </Button>
              ) : (
                <Button variant="outline" className="min-h-11 px-4" disabled>
                  Next
                </Button>
              )}
            </div>
          ) : null}
        </nav>
      ) : null}
    </div>
  )
}
