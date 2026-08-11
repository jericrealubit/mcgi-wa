/**
 * Hand-maintained mirror of supabase/migrations/0001_init.sql.
 *
 * Once the Supabase project exists, replace this file with generated types:
 *   npx supabase gen types typescript --project-id <id> > lib/types/database.ts
 */

export type AppRole =
  | "member"
  | "group_servant"
  | "secretary"
  | "deacon"
  | "admin"
  | "super_admin"

/**
 * Lifecycle of a profile row.
 *
 * `pending` is a self-submitted application from /signup that no staff member
 * has looked at yet. Nothing in the product treats a pending row as a member:
 * both anonymous registration RPCs filter to `active`, so an applicant cannot
 * register for an event until an admin approves them.
 */
export type ProfileStatus = "pending" | "active" | "rejected"

export type EventStatus = "draft" | "open" | "closed"

export type PaymentStatus =
  | "unpaid"
  | "pending_verification"
  | "paid"
  | "waived"

export type RegistrationMethod = "self_scan" | "self_manual" | "staff_scan"

export interface GroupRow {
  id: string
  group_number: string
  group_name: string
  /** Language the group meets in, e.g. "en", "tl" */
  locale: string | null
  created_at: string
  updated_at: string
}

export interface ProfileRow {
  id: string
  /** null until the member first signs in and link_auth_user() binds them */
  auth_user_id: string | null
  /**
   * Value inside the member's physical ID QR code, e.g. "M21060436E".
   *
   * Null only while `status` is `pending` — staff assign it at approval. The
   * `profiles_active_needs_digital_id` CHECK enforces that, so any active
   * member is guaranteed to have one.
   */
  public_digital_id: string | null
  church_id: string
  first_name: string
  last_name: string
  locale: string | null
  group_id: string | null
  mobile_number: string | null
  /** E.164 digits only, derived from mobile_number by a trigger */
  mobile_normalized: string | null
  email: string | null
  home_address: string | null
  /** Nullable: most records predate the field and it is never required. */
  baptism_date: string | null
  /**
   * Member ID an applicant scanned off their own card at /signup.
   *
   * UNVERIFIED user input, and not unique. Never match on it and never grant
   * anything from it — it exists so staff can see what was claimed while they
   * fill in the real `public_digital_id`, and approve_member_signup() clears it.
   */
  claimed_digital_id: string | null
  role: AppRole
  /** Only an admin may change this — see guard_profile_privileges(). */
  status: ProfileStatus
  created_at: string
  updated_at: string
}

export interface EventRow {
  id: string
  name: string
  description: string | null
  event_date: string | null
  location: string | null
  registration_fee: number
  registration_slug: string
  status: EventStatus
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface RegistrationRow {
  id: string
  event_id: string
  /** profiles.id of the member being registered, not auth.users.id */
  user_id: string
  /** Copied from the event at registration time so later fee changes don't apply retroactively */
  registration_fee: number
  payment_status: PaymentStatus
  /** Stamped by the guard_payment_confirmation() trigger, not by the client */
  payment_confirmed_by: string | null
  payment_confirmed_at: string | null
  registration_method: RegistrationMethod
  /** Staff member who registered them; null for anonymous self-registration */
  registered_by: string | null
  checked_in: boolean
  checked_in_at: string | null
  created_at: string
}

/** Join row: which groups a deacon oversees */
export interface DeaconGroupRow {
  deacon_id: string
  group_id: string
}

/** Shape of the public.registration_details view (admin registrations screen) */
export interface RegistrationDetailsRow {
  /** registrations.id */
  id: string
  event_id: string
  event_name: string
  user_id: string
  public_digital_id: string
  first_name: string
  last_name: string
  mobile_number: string | null
  group_number: string | null
  registration_fee: number
  payment_status: PaymentStatus
  registration_method: RegistrationMethod
  checked_in: boolean
  created_at: string
}

/** Shape returned by public.lookup_member_for_registration() */
export interface MemberLookupRow {
  profile_id: string
  display_name: string
  group_number: string | null
  already_registered: boolean
}

/** Shape returned by public.register_for_event() */
export interface RegistrationResultRow {
  registration_id: string
  display_name: string
  payment_state: PaymentStatus
}
