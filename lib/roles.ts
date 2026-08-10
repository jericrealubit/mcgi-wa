import type { AppRole } from "@/lib/types/database"

/**
 * Role ranks, ascending — mirrors PLAN.md §6.
 *
 * `deacon` outranks `secretary` because a deacon holds secretary powers across
 * every group they oversee, not just their own.
 *
 * KEEP IN SYNC WITH SQL. `isStaff()` mirrors `public.is_staff()` and
 * `canConfirmPayment()` mirrors `public.can_confirm_payment()` in
 * supabase/migrations/0001_init.sql. If these diverge, the UI offers controls
 * the database will refuse — the user sees a button, clicks it, and gets a
 * 42501. The database is the boundary; this is only for hiding what won't work.
 */
export const ROLE_RANK: Record<AppRole, number> = {
  member: 0,
  group_servant: 1,
  secretary: 2,
  deacon: 3,
  admin: 4,
  super_admin: 5,
}

/** Human labels for tables, selects, and badges. */
export const ROLE_LABELS: Record<AppRole, string> = {
  member: "Member",
  group_servant: "Group servant",
  secretary: "Secretary",
  deacon: "Deacon",
  admin: "Admin",
  super_admin: "Super admin",
}

/**
 * Null/undefined is "no role at all" and never satisfies a minimum — matching
 * the `coalesce(..., false)` the SQL helpers wrap every check in.
 */
export function roleAtLeast(
  role: AppRole | null | undefined,
  min: AppRole
): boolean {
  if (!role) return false
  return ROLE_RANK[role] >= ROLE_RANK[min]
}

/** Mirrors `public.is_staff()`: group_servant and up. */
export function isStaff(role: AppRole | null | undefined): boolean {
  return roleAtLeast(role, "group_servant")
}

/** Mirrors `public.can_confirm_payment()`: secretary and up. */
export function canConfirmPayment(role: AppRole | null | undefined): boolean {
  return roleAtLeast(role, "secretary")
}

/** Org-wide reach: manage events, all members, all registrations. */
export function isAdmin(role: AppRole | null | undefined): boolean {
  return roleAtLeast(role, "admin")
}

/** Role assignment, groups, and deacon→group mapping. */
export function isSuperAdmin(role: AppRole | null | undefined): boolean {
  return roleAtLeast(role, "super_admin")
}
