import { Card, CardContent } from "@/components/ui/card"
import { requireRole } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import type { GroupRow, ProfileRow } from "@/lib/types/database"

import { ProfileForm } from "./profile-form"

export const dynamic = "force-dynamic"

export const metadata = { title: "My details" }

const PROFILE_COLUMNS =
  "id, first_name, last_name, mobile_number, email, home_address, church_id, baptism_date, public_digital_id, groups!profiles_group_id_fkey(group_number, group_name)"

type MyProfile = Pick<
  ProfileRow,
  | "id"
  | "first_name"
  | "last_name"
  | "mobile_number"
  | "email"
  | "home_address"
  | "church_id"
  | "baptism_date"
  | "public_digital_id"
> & {
  groups: Pick<GroupRow, "group_number" | "group_name"> | null
}

/** Read-only rows: what the member can see about themselves but not change. */
function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b py-3 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  )
}

export default async function ProfilePage() {
  const { profile: session } = await requireRole("member")

  const supabase = await createClient()

  // Scoped to the caller's own id rather than leaning on RLS alone: a staff
  // member also satisfies "staff reads scoped profiles", so an unfiltered
  // read here would return whichever group row sorted first, not theirs.
  const { data } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", session.id)
    .maybeSingle<MyProfile>()

  // requireRole() already resolved a profile for this session, so a miss here
  // is a transient read failure rather than a missing member.
  if (!data) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          We couldn&rsquo;t load your details just now. Refresh to try again.
        </CardContent>
      </Card>
    )
  }

  const groupLabel = data.groups
    ? `${data.groups.group_number} — ${data.groups.group_name}`
    : "Not assigned"

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-medium">My details</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Keep your mobile number current — it&rsquo;s how a group servant finds
          you at an event.
        </p>
      </header>

      <ProfileForm
        firstName={data.first_name}
        lastName={data.last_name}
        mobileNumber={data.mobile_number}
        homeAddress={data.home_address}
      />

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Managed by the church</h2>

        <Card>
          <CardContent>
            <dl className="flex flex-col">
              <DetailRow
                label="Member ID"
                value={data.public_digital_id ?? "Not assigned"}
              />
              <DetailRow label="Church ID" value={data.church_id} />
              <DetailRow label="Group" value={groupLabel} />
              <DetailRow label="Email" value={data.email ?? "Not set"} />
              <DetailRow
                label="Baptism date"
                value={data.baptism_date ?? "Not recorded"}
              />
            </dl>
          </CardContent>
        </Card>

        <p className="text-xs text-pretty text-muted-foreground">
          Ask a group servant to change any of these. Your email is how you sign
          in, so it&rsquo;s changed for you rather than by you.
        </p>
      </section>
    </div>
  )
}
