"use client"

import { useState, useTransition } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import { updateMyProfile } from "./actions"

/**
 * The four fields a member may change about themselves.
 *
 * Everything else on this screen is read-only text rendered by the server —
 * member ID, group, email, church ID and baptism date are all staff-managed,
 * and offering an input the database would refuse is worse than not offering
 * one. See actions.ts for why email in particular is not here.
 */
export function ProfileForm({
  firstName: initialFirstName,
  lastName: initialLastName,
  mobileNumber: initialMobile,
  homeAddress: initialAddress,
}: {
  firstName: string
  lastName: string
  mobileNumber: string | null
  homeAddress: string | null
}) {
  const [isPending, startTransition] = useTransition()

  const [firstName, setFirstName] = useState(initialFirstName)
  const [lastName, setLastName] = useState(initialLastName)
  const [mobileNumber, setMobileNumber] = useState(initialMobile ?? "")
  const [homeAddress, setHomeAddress] = useState(initialAddress ?? "")

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    startTransition(async () => {
      const result = await updateMyProfile({
        firstName,
        lastName,
        mobileNumber,
        homeAddress,
      })

      if (result.ok) toast.success(result.message)
      else toast.error(result.message)
    })
  }

  const canSubmit =
    !isPending && firstName.trim().length > 0 && lastName.trim().length > 0

  return (
    <Card>
      <CardContent>
        <form className="flex flex-col gap-5" onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="firstName">First name</Label>
              <Input
                id="firstName"
                name="firstName"
                required
                autoComplete="given-name"
                className="h-11 sm:h-9"
                value={firstName}
                onValueChange={setFirstName}
                disabled={isPending}
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="lastName">Last name</Label>
              <Input
                id="lastName"
                name="lastName"
                required
                autoComplete="family-name"
                className="h-11 sm:h-9"
                value={lastName}
                onValueChange={setLastName}
                disabled={isPending}
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="mobileNumber">Mobile number</Label>
            <Input
              id="mobileNumber"
              name="mobileNumber"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0412 345 678"
              className="h-11 sm:h-9"
              value={mobileNumber}
              onValueChange={setMobileNumber}
              disabled={isPending}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="homeAddress">Home address</Label>
            <Input
              id="homeAddress"
              name="homeAddress"
              autoComplete="street-address"
              className="h-11 sm:h-9"
              value={homeAddress}
              onValueChange={setHomeAddress}
              disabled={isPending}
            />
          </div>

          <Button
            type="submit"
            size="lg"
            className="h-11 w-full sm:w-auto sm:self-start"
            disabled={!canSubmit}
          >
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            Save changes
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
