import Link from "next/link"

import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { StatCard } from "@/components/admin/stat-card"
import { buttonVariants } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { DeaconGroupRow, GroupRow, ProfileRow } from "@/lib/types/database"
import { cn } from "@/lib/utils"

import { DeaconGroups, type DeaconSummary, type GroupOption } from "./deacon-groups"
import { RoleAssigner } from "./role-assigner"

// Per-viewer: RLS scopes every read below, and the whole screen is a live
// picture of who currently holds what. A cached copy is a stale permissions
// list, which is the one thing this page must never show.
export const dynamic = "force-dynamic"

export const metadata = { title: "Roles" }

/**
 * Ceilings. Staff are a handful of people even in a large congregation, so
 * neither of these should ever bite — they exist so a seeding accident can't
 * try to render every profile into one table.
 */
const STAFF_LIMIT = 200
const SEARCH_LIMIT = 25

/** Longest `?q=` we will build an ilike pattern from. */
const SEARCH_MAX_LENGTH = 40

/**
 * Allow-list, mirroring /admin/registrations: `,` `(` `)` and `*` are all
 * PostgREST filter syntax, so anything outside this set is replaced before it
 * reaches the `or(...)` list below and the search box can never widen its own
 * query.
 */
const SEARCH_DISALLOWED = /[^A-Za-z0-9 .'-]/g

const PROFILE_COLUMNS =
  "id, first_name, last_name, public_digital_id, role, group_id"

type StaffRow = Pick<
  ProfileRow,
  "id" | "first_name" | "last_name" | "public_digital_id" | "role" | "group_id"
>

type GroupSummary = Pick<GroupRow, "id" | "group_number" | "group_name">

/**
 * `public_digital_id` became nullable in 0003 (pending applicants have none),
 * but both queries here are restricted to active members and
 * profiles_active_needs_digital_id guarantees those have one. This satisfies
 * the type; it is not expected to render.
 */
function memberIdLabel(value: string | null): string {
  return value ?? "—"
}

function parseSearch(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value) return ""

  return value.replace(SEARCH_DISALLOWED, " ").trim().slice(0, SEARCH_MAX_LENGTH)
}

export default async function RolesPage({
  searchParams,
}: PageProps<"/admin/roles">) {
  // super_admin only. guard_profile_privileges() (0002_privilege_guards.sql)
  // raises insufficient_role_to_change_role for anyone below, so a lower role
  // would reach this screen only to watch every control fail.
  const { profile: viewer } = await requireRole("super_admin")

  const sp = await searchParams
  const search = parseSearch(sp.q)

  // Anon-key client (PLAN.md §8.3). A super_admin's oversees_group() returns
  // true for every group, so these reads are already org-wide — no filter of
  // our own belongs here.
  const supabase = await createClient()

  // `role` is a Postgres enum declared lowest-to-highest, so ordering by it
  // descending puts super admins at the top without a client-side sort.
  const staffQuery = supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("status", "active")
    .neq("role", "member")
    .order("role", { ascending: false })
    .order("last_name", { ascending: true })
    .limit(STAFF_LIMIT)
    .returns<StaffRow[]>()

  const groupsQuery = supabase
    .from("groups")
    .select("id, group_number, group_name")
    .order("group_number", { ascending: true })
    .returns<GroupSummary[]>()

  const assignmentsQuery = supabase
    .from("deacon_groups")
    .select("deacon_id, group_id")
    .returns<DeaconGroupRow[]>()

  // `search` is sanitised above; nothing in it can escape the or(...) list.
  //
  // Restricted to active members: a pending row from /signup carries
  // role = 'member', so without this an unapproved applicant would surface here
  // and could be granted a staff role — an approval by the back door, skipping
  // /admin/signups and never being assigned a member ID.
  const searchQuery = search
    ? supabase
        .from("profiles")
        .select(PROFILE_COLUMNS)
        .eq("status", "active")
        .or(
          `first_name.ilike.%${search}%,last_name.ilike.%${search}%,public_digital_id.ilike.%${search}%`
        )
        .order("last_name", { ascending: true })
        .limit(SEARCH_LIMIT)
        .returns<StaffRow[]>()
    : null

  const [staffResult, groupsResult, assignmentsResult, searchResult] =
    await Promise.all([staffQuery, groupsQuery, assignmentsQuery, searchQuery])

  const staff = staffResult.data ?? []
  const staffFailed = Boolean(staffResult.error)
  const staffTruncated = staff.length === STAFF_LIMIT

  const groups = groupsResult.data ?? []
  const assignments = assignmentsResult.data ?? []
  const assignmentsFailed = Boolean(assignmentsResult.error)

  // Short form for the table cell, long form for the assignment picker, where
  // the number alone is not enough to pick confidently.
  const groupShortLabels = new Map(
    groups.map((group) => [group.id, `Group ${group.group_number}`])
  )
  const groupOptions: GroupOption[] = groups.map((group) => ({
    id: group.id,
    label: `Group ${group.group_number} — ${group.group_name}`,
  }))

  const staffIds = new Set(staff.map((row) => row.id))

  // Anyone already in the table above is dropped: two live role selects for
  // one person, side by side, is a way to lose track of what you just changed.
  const searchMatches = searchResult?.data ?? []
  const searchRows = searchMatches.filter((row) => !staffIds.has(row.id))
  const searchFailed = Boolean(searchResult?.error)
  // Counted before the staff filter above: the cap applies to what the query
  // returned, not to what survived being de-duplicated against the table.
  const searchTruncated = searchMatches.length === SEARCH_LIMIT

  const deacons = staff.filter((row) => row.role === "deacon")

  const deaconSummaries: DeaconSummary[] = deacons.map((row) => ({
    id: row.id,
    name: `${row.first_name} ${row.last_name}`,
    publicDigitalId: memberIdLabel(row.public_digital_id),
    groupIds: assignments
      .filter((assignment) => assignment.deacon_id === row.id)
      .map((assignment) => assignment.group_id),
  }))

  const superAdminCount = staff.filter(
    (row) => row.role === "super_admin"
  ).length
  const unassignedDeacons = deaconSummaries.filter(
    (deacon) => deacon.groupIds.length === 0
  ).length

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Roles"
        description="Who can do what. Every change here takes effect immediately, on every screen, for the person named."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Super admins"
          value={staffFailed ? null : superAdminCount}
          hint={
            staffFailed
              ? "Couldn't load"
              : superAdminCount <= 1
                ? "The last one can't be demoted"
                : "Can hand out any role, including this one"
          }
          emphasis
        />
        <StatCard
          label="Deacons"
          value={staffFailed ? null : deaconSummaries.length}
          hint={staffFailed ? "Couldn't load" : "Scoped to the groups below"}
        />
        <StatCard
          label="Deacons with no groups"
          value={staffFailed || assignmentsFailed ? null : unassignedDeacons}
          hint={
            staffFailed || assignmentsFailed
              ? "Couldn't load"
              : unassignedDeacons > 0
                ? "They currently see nothing at all"
                : "Everyone is scoped to at least one group"
          }
        />
      </div>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-medium">Staff and roles</h2>
          <p className="text-sm text-muted-foreground text-pretty">
            Everyone above plain member. Search to find any member and promote
            them. You can&rsquo;t change your own role — the database refuses
            it, so that a hijacked session can&rsquo;t re-grant itself.
          </p>
        </div>

        {/*
          A plain GET form: no JavaScript, and the result is a URL another super
          admin can be sent. Same reasoning as the filters on /admin/payments.
        */}
        <form
          method="get"
          className="flex flex-wrap items-end gap-2"
          aria-label="Search members"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="member-search" className="text-sm font-medium">
              Find a member
            </label>
            <input
              id="member-search"
              name="q"
              type="search"
              inputMode="search"
              autoComplete="off"
              defaultValue={search}
              maxLength={SEARCH_MAX_LENGTH}
              placeholder="Name or member ID"
              className="h-11 w-full min-w-56 rounded-lg border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:h-9 dark:bg-input/30"
            />
          </div>

          <button
            type="submit"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-11 px-4 sm:h-9"
            )}
          >
            Search
          </button>

          {search ? (
            <Link
              href="/admin/roles"
              className={cn(
                buttonVariants({ variant: "ghost" }),
                "h-11 px-4 sm:h-9"
              )}
            >
              Clear search
            </Link>
          ) : null}
        </form>

        {staffFailed ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            We couldn&rsquo;t load the staff list. Refresh to try again.
          </p>
        ) : (
          // Table renders its own overflow-x-auto container, so the row scrolls
          // inside the card instead of pushing the page sideways on a phone.
          <div className="rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead>Current role</TableHead>
                  <TableHead>Change to</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.length === 0 ? (
                  <DataTableEmpty
                    colSpan={4}
                    title="Nobody holds a staff role yet"
                    description="Every profile is still a plain member. Search above to find someone and give them their first role."
                  />
                ) : (
                  staff.map((row) => (
                    <RoleAssigner
                      key={row.id}
                      profileId={row.id}
                      memberName={`${row.first_name} ${row.last_name}`}
                      publicDigitalId={memberIdLabel(row.public_digital_id)}
                      groupLabel={
                        row.group_id
                          ? (groupShortLabels.get(row.group_id) ?? null)
                          : null
                      }
                      currentRole={row.role}
                      isSelf={row.id === viewer.id}
                    />
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}

        {staffTruncated ? (
          <p className="text-sm text-muted-foreground">
            Showing the first {STAFF_LIMIT}. Search to find anyone not listed.
          </p>
        ) : null}

        {search ? (
          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">
              Search results for &ldquo;{search}&rdquo;
            </h3>

            {searchFailed ? (
              <p
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
              >
                We couldn&rsquo;t run that search. Try again.
              </p>
            ) : (
              <div className="rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Group</TableHead>
                      <TableHead>Current role</TableHead>
                      <TableHead>Change to</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {searchRows.length === 0 ? (
                      <DataTableEmpty
                        colSpan={4}
                        title="No other members match that"
                        description="Anyone already in the staff table above isn't repeated here. Try a surname or the member ID from their physical card."
                      />
                    ) : (
                      searchRows.map((row) => (
                        <RoleAssigner
                          key={row.id}
                          profileId={row.id}
                          memberName={`${row.first_name} ${row.last_name}`}
                          publicDigitalId={memberIdLabel(row.public_digital_id)}
                          groupLabel={
                            row.group_id
                              ? (groupShortLabels.get(row.group_id) ?? null)
                              : null
                          }
                          currentRole={row.role}
                          isSelf={row.id === viewer.id}
                        />
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            )}

            {searchTruncated ? (
              <p className="text-sm text-muted-foreground">
                Showing the first {SEARCH_LIMIT}. Narrow the search to find
                anyone not listed.
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-medium">Deacon assignments</h2>
          <p className="text-sm text-muted-foreground text-pretty">
            A deacon can only see the groups assigned here. Demoting someone out
            of deacon clears their assignments, so a later re-promotion starts
            from nothing rather than quietly restoring old oversight.
          </p>
        </div>

        {assignmentsFailed ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            We couldn&rsquo;t load the deacon assignments. Refresh to try again.
          </p>
        ) : deaconSummaries.length === 0 ? (
          <DataTableEmpty
            title="No deacons yet"
            description="Give someone the deacon role above and the groups they oversee will be set here."
          />
        ) : (
          <DeaconGroups deacons={deaconSummaries} groups={groupOptions} />
        )}
      </section>
    </div>
  )
}
