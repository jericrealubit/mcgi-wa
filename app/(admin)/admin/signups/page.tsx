import { DataTableEmpty } from "@/components/admin/data-table-empty"
import { PageHeader } from "@/components/admin/page-header"
import { StatCard } from "@/components/admin/stat-card"
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { describePostgresError } from "@/lib/admin-errors"
import { requireRole } from "@/lib/auth"
import { isSuperAdmin } from "@/lib/roles"
import { createClient } from "@/lib/supabase/server"
import type { GroupRow, ProfileRow } from "@/lib/types/database"

import {
  SignupRow,
  type GroupOption,
  type SignupListItem,
} from "./signup-row"

// Per-viewer data behind RLS, and it changes the moment someone approves a
// row — the same reasoning as every other admin screen.
export const dynamic = "force-dynamic"

export const metadata = { title: "Applications" }

const COLUMN_COUNT = 7

/**
 * Named explicitly so a column added to `profiles` later does not silently
 * start flowing into the admin UI.
 */
const SIGNUP_COLUMNS =
  "id, first_name, last_name, mobile_number, email, home_address, church_id, locale, baptism_date, claimed_digital_id, created_at"

type SignupRecord = Pick<
  ProfileRow,
  | "id"
  | "first_name"
  | "last_name"
  | "mobile_number"
  | "email"
  | "home_address"
  | "church_id"
  | "locale"
  | "baptism_date"
  | "claimed_digital_id"
  | "created_at"
>

type GroupRecord = Pick<GroupRow, "id" | "group_number" | "group_name">

/** en-AU everywhere: this is a WA chapter and 9/12 must not read as September. */
function formatSubmitted(iso: string): string {
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso))
}

function toSignupItem(row: SignupRecord): SignupListItem {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    mobileNumber: row.mobile_number,
    email: row.email,
    homeAddress: row.home_address,
    churchId: row.church_id,
    locale: row.locale,
    baptismDate: row.baptism_date,
    claimedDigitalId: row.claimed_digital_id,
    submittedAt: formatSubmitted(row.created_at),
    submittedAtIso: row.created_at,
  }
}

/**
 * The approval queue for /signup applications.
 *
 * Admin and above. That is not an arbitrary choice: a pending row has no
 * group, and oversees_group(null) (0001_init.sql:271) is true only for admin
 * and super_admin — so a group servant reaching this screen would see an empty
 * table and be confused rather than refused. approve_member_signup() enforces
 * the same rule in the database.
 */
export default async function SignupsPage() {
  const { profile: viewer } = await requireRole("admin")

  // Anon-key client (PLAN.md §8.3). No status predicate is redundant here —
  // "pending" is what makes a row an application rather than a member — but
  // there is deliberately no *group* predicate: RLS already decides reach.
  const supabase = await createClient()

  const [rowsResult, groupsResult] = await Promise.all([
    supabase
      .from("profiles")
      .select(SIGNUP_COLUMNS, { count: "exact" })
      .eq("status", "pending")
      // Oldest first: an application that has been waiting three weeks should
      // not be pushed down the page by this morning's.
      .order("created_at", { ascending: true })
      .returns<SignupRecord[]>(),
    supabase
      .from("groups")
      .select("id, group_number, group_name")
      .order("group_number", { ascending: true })
      .returns<GroupRecord[]>(),
  ])

  const rows = rowsResult.data ?? []
  const total = rowsResult.count ?? 0
  const loadError = rowsResult.error
    ? describePostgresError(rowsResult.error)
    : null

  const groupOptions: GroupOption[] = (groupsResult.data ?? []).map((group) => ({
    value: group.id,
    label: `${group.group_number} — ${group.group_name}`,
  }))

  // Mirrors guard_profile_privileges(): only a super_admin may hand out a role
  // above member, so nobody else is offered the control.
  const canAssignRole = isSuperAdmin(viewer.role)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Applications"
        description="People who applied to join through the public form. Approving one assigns their member ID and makes them a real member. A card ID shown here was scanned by the applicant and has not been checked — read it against the physical card before you approve."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Waiting for review"
          value={loadError ? null : total}
          hint={loadError ? "Couldn't load" : undefined}
          emphasis={!loadError && total > 0}
        />
      </div>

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
              <TableHead>Applicant</TableHead>
              <TableHead>Card ID</TableHead>
              <TableHead>Mobile</TableHead>
              <TableHead>Address</TableHead>
              <TableHead>Baptised</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <DataTableEmpty
                colSpan={COLUMN_COUNT}
                title="Nothing waiting"
                description="Applications from the public join form land here. When one does, approving it assigns a member ID and lets that person sign in."
              />
            ) : (
              rows.map((row) => (
                <SignupRow
                  key={row.id}
                  signup={toSignupItem(row)}
                  groupOptions={groupOptions}
                  canAssignRole={canAssignRole}
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
