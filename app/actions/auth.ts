"use server"

import { redirect } from "next/navigation"

import { createClient } from "@/lib/supabase/server"

/**
 * Clear the session and return to the sign-in form.
 *
 * A Server Action so it can be used as a plain `<form action={signOut}>`,
 * which works without JavaScript and needs no client component.
 */
export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect("/login")
}
