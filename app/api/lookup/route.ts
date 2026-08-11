import { NextResponse } from "next/server"
import { z } from "zod"

import {
  checkRateLimit,
  clientIp,
  hashIp,
  recordLookupAttempt,
  verifyTurnstile,
} from "@/lib/security"
import { createAdminClient } from "@/lib/supabase/admin"
import type { MemberLookupRow } from "@/lib/types/database"

export const runtime = "nodejs"

const bodySchema = z.object({
  identifier: z.string().trim().min(3).max(64),
  eventSlug: z.string().trim().min(1).max(120),
  turnstileToken: z.string().optional(),
})

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))

  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 })
  }

  const { identifier, eventSlug, turnstileToken } = parsed.data
  const ip = clientIp(request.headers)
  const ipHash = hashIp(ip, "lookup")

  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return NextResponse.json({ error: "verification_failed" }, { status: 403 })
  }

  if (!(await checkRateLimit(ipHash, "lookup"))) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 })
  }

  const { data, error } = await createAdminClient().rpc(
    "lookup_member_for_registration",
    { p_identifier: identifier, p_event_slug: eventSlug }
  )

  if (error) {
    return NextResponse.json({ error: "lookup_failed" }, { status: 500 })
  }

  const member = (data as MemberLookupRow[] | null)?.[0] ?? null

  await recordLookupAttempt(ipHash, identifier, member !== null)

  // Deliberately the same 404 shape whether the ID is malformed or simply
  // absent — don't confirm which IDs exist.
  if (!member) {
    return NextResponse.json({ error: "member_not_found" }, { status: 404 })
  }

  return NextResponse.json({
    member: {
      displayName: member.display_name,
      groupNumber: member.group_number,
      alreadyRegistered: member.already_registered,
    },
  })
}
