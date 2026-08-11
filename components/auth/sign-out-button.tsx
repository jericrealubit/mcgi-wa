"use client"

import { useFormStatus } from "react-dom"
import { LogOut } from "lucide-react"

import { signOut } from "@/app/actions/auth"
import { Button } from "@/components/ui/button"

/**
 * Split out so it can read useFormStatus(), which only reports the pending
 * state of a form *above* it in the tree.
 */
function SubmitButton() {
  const { pending } = useFormStatus()

  return (
    <Button type="submit" variant="ghost" size="sm" disabled={pending}>
      <LogOut aria-hidden="true" />
      {pending ? "Signing out…" : "Sign out"}
    </Button>
  )
}

/**
 * Sign out via the `signOut` server action.
 *
 * A plain <form action={...}> rather than an onClick handler, so it still works
 * with JavaScript unavailable and needs no client-side Supabase call. The
 * action clears the session cookies and redirects to /login.
 */
export function SignOutButton() {
  return (
    <form action={signOut}>
      <SubmitButton />
    </form>
  )
}
