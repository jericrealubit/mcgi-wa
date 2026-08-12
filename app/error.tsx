"use client" // Error boundaries must be Client Components

import Link from "next/link"
import { useEffect } from "react"
import { AlertCircle, RotateCw } from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/**
 * Fallback for any unhandled error below the root layout — public pages,
 * /admin, and /dashboard alike.
 *
 * Without this file Next renders its own bare fallback ("missing required
 * error components"), which is what a member saw when a sign-in link landed
 * on a page that could not handle it.
 *
 * Note the prop is `retry`, not `reset`: Next 16 renamed it. Using the old
 * name silently gives you an undefined function and a button that does
 * nothing.
 *
 * This boundary does NOT cover the root layout itself — that is what
 * app/global-error.tsx is for.
 */
export default function Error({
  error,
  retry,
}: {
  error: Error & { digest?: string }
  retry: () => void
}) {
  useEffect(() => {
    // Server Component errors reach the client stripped of their message, so
    // this is mostly useful in development. `digest` is the handle that ties
    // this render to the real error in the server logs.
    console.error(error)
  }, [error])

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
        <AlertCircle className="size-10 text-muted-foreground" />

        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Something went wrong
          </h1>
          <p className="text-sm text-pretty text-muted-foreground">
            This page didn&rsquo;t load. Trying again usually fixes it — if it
            keeps happening, let a group servant know.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Button size="lg" className="h-11" onClick={() => retry()}>
            <RotateCw />
            Try again
          </Button>
          <Link
            href="/"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "h-11"
            )}
          >
            Go to the home page
          </Link>
        </div>

        {/*
         * Shown so somebody reporting the problem can quote it, and staff can
         * find the matching server log. It is a hash, not error detail — it
         * leaks nothing about the schema or the failure.
         */}
        {error.digest ? (
          <p className="font-mono text-xs text-muted-foreground">
            Reference: {error.digest}
          </p>
        ) : null}
      </div>
    </main>
  )
}
