import { describePostgresError } from "@/lib/admin-errors"
import { requireStaff } from "@/lib/auth"
import { toCsv, type CsvHeader, type CsvRow } from "@/lib/csv"
import { createClient } from "@/lib/supabase/server"
import type { RegistrationDetailsRow } from "@/lib/types/database"

import {
  EXPORT_MAX_ROWS,
  METHOD_LABELS,
  PAYMENT_LABELS,
  parseFilters,
  registrationsQuery,
} from "../query"

// The rows are per-viewer and behind RLS. A cached CSV would be one staff
// member's data handed to the next person who clicks Export.
export const dynamic = "force-dynamic"

/**
 * Columns, in order. `headers` is also the allow-list — a column added to the
 * view does not appear in a download until it is named here.
 */
const HEADERS: readonly CsvHeader[] = [
  { key: "member", label: "Member" },
  { key: "member_id", label: "Member ID" },
  { key: "group", label: "Group" },
  { key: "event", label: "Event" },
  { key: "mobile", label: "Mobile" },
  { key: "fee", label: "Fee (AUD)" },
  { key: "payment_status", label: "Payment status" },
  { key: "checked_in", label: "Checked in" },
  { key: "method", label: "Registration method" },
  { key: "registered_at", label: "Registered at" },
]

function toExportRow(row: RegistrationDetailsRow): CsvRow {
  return {
    member: [row.first_name, row.last_name].filter(Boolean).join(" ").trim(),
    member_id: row.public_digital_id,
    group: row.group_number,
    event: row.event_name,
    mobile: row.mobile_number,
    fee: row.registration_fee,
    payment_status: PAYMENT_LABELS[row.payment_status],
    checked_in: row.checked_in ? "Yes" : "No",
    method: METHOD_LABELS[row.registration_method],
    // ISO 8601 as stored. A spreadsheet's own locale settings mangle a
    // pre-formatted date far more often than they mangle this.
    registered_at: row.created_at,
  }
}

export async function GET(request: Request) {
  // A Route Handler is its own entry point — the /admin layout's gate does not
  // run for it. Without this line the export is an unauthenticated dump of
  // every registration the anon role can reach.
  await requireStaff()

  // Anon-key client, exactly like the screen: RLS scopes the export to the
  // same rows the viewer can already see. Reaching for lib/supabase/admin.ts
  // here is how a group servant walks off with the whole org's data.
  const supabase = await createClient()

  const url = new URL(request.url)
  const filters = parseFilters(Object.fromEntries(url.searchParams))

  const { data, error } = await registrationsQuery(supabase, filters)
    .range(0, EXPORT_MAX_ROWS - 1)
    .returns<RegistrationDetailsRow[]>()

  if (error) {
    return new Response(describePostgresError(error), {
      status: 500,
      headers: { "content-type": "text/plain; charset=utf-8" },
    })
  }

  const csv = toCsv((data ?? []).map(toExportRow), HEADERS)
  const filename = `registrations-${new Date().toISOString().slice(0, 10)}.csv`

  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      // Never let a proxy or the browser keep somebody else's export.
      "cache-control": "no-store, private",
    },
  })
}
