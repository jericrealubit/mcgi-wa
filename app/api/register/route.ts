import { NextResponse } from "next/server"
import { z } from "zod"

import { clientIp, verifyTurnstile } from "@/lib/security"
import { createAdminClient } from "@/lib/supabase/admin"
import type { RegistrationResultRow } from "@/lib/types/database"

export const runtime = "nodejs"

const bodySchema = z.object({
  identifier: z.string().trim().min(3).max(64),
  eventSlug: z.string().trim().min(1).max(120),
  declaredPaid: z.boolean(),
  method: z.enum(["self_scan", "self_manual"]),
  turnstileToken: z.string().optional(),
})

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))

  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 })
  }

  const { identifier, eventSlug, declaredPaid, method, turnstileToken } =
    parsed.data

  if (!(await verifyTurnstile(turnstileToken, clientIp(request.headers)))) {
    return NextResponse.json({ error: "verification_failed" }, { status: 403 })
  }

  const { data, error } = await createAdminClient().rpc("register_for_event", {
    p_identifier: identifier,
    p_event_slug: eventSlug,
    p_declared_paid: declaredPaid,
    p_method: method,
  })

  if (error) {
    // The RPC raises these by name; map them to something the UI can act on.
    const known = ["member_not_found", "event_not_open"] as const
    const matched = known.find((code) => error.message.includes(code))

    if (matched) {
      return NextResponse.json({ error: matched }, { status: 404 })
    }

    return NextResponse.json({ error: "registration_failed" }, { status: 500 })
  }

  const result = (data as RegistrationResultRow[] | null)?.[0] ?? null

  if (!result) {
    return NextResponse.json({ error: "registration_failed" }, { status: 500 })
  }

  return NextResponse.json({
    registrationId: result.registration_id,
    displayName: result.display_name,
    paymentState: result.payment_state,
  })
}
