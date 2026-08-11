import { Card, CardContent } from "@/components/ui/card"
import { requireRole } from "@/lib/auth"

import { MemberIdQr } from "./member-id-qr"

export const dynamic = "force-dynamic"

export const metadata = { title: "My ID" }

/**
 * The member's own ID QR, so a forgotten physical card isn't a blocked
 * check-in.
 *
 * The payload matches what the printed cards encode, so /admin/check-in reads
 * it with the scanner it already has — see parseScannedId() in lib/mobile.ts.
 *
 * The layout only lets active members this far, so public_digital_id is
 * non-null in practice (profiles_active_needs_digital_id guarantees it). The
 * null branch stays as an honest fallback rather than a `!`.
 */
export default async function MemberIdPage() {
  const { profile } = await requireRole("member")

  const name = `${profile.first_name} ${profile.last_name}`.trim()

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-medium">My ID</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Show this to a group servant to be checked in. It&rsquo;s the same
          code as the one on your physical card.
        </p>
      </header>

      {profile.public_digital_id ? (
        <MemberIdQr
          publicDigitalId={profile.public_digital_id}
          memberName={name}
        />
      ) : (
        <Card>
          <CardContent className="py-8 text-center text-sm text-pretty text-muted-foreground">
            You don&rsquo;t have a member ID yet. Ask a group servant to assign
            one from your physical card.
          </CardContent>
        </Card>
      )}
    </div>
  )
}
