"use client"

import { forwardRef } from "react"

import { OTP_LENGTH, normalizeOtpInput } from "@/lib/otp"
import { cn } from "@/lib/utils"

/**
 * Six-digit code input.
 *
 * Hand-written rather than pulled from the registry: `input-otp` is not in the
 * `base-nova` variant. A SINGLE input (not six boxes) is deliberate — it is
 * what `autoComplete="one-time-code"` needs for Android to autofill the code
 * straight from the SMS/notification, which is the whole point of the fallback.
 * The wide tracking and monospace face make one field read as a code field.
 *
 * Calls `onComplete` once the sixth digit lands, so the form can auto-submit.
 */
export const OtpInput = forwardRef<
  HTMLInputElement,
  {
    value: string
    onChange: (value: string) => void
    onComplete?: (value: string) => void
    disabled?: boolean
    invalid?: boolean
    id?: string
  }
>(function OtpInput(
  { value, onChange, onComplete, disabled, invalid, id },
  ref
) {
  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const next = normalizeOtpInput(event.target.value)
    onChange(next)
    if (next.length === OTP_LENGTH) onComplete?.(next)
  }

  return (
    <input
      ref={ref}
      id={id}
      // one-time-code is what triggers OS autofill; inputMode + pattern bring up
      // the numeric keypad and keep non-digits out on mobile.
      autoComplete="one-time-code"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={OTP_LENGTH}
      value={value}
      onChange={handleChange}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      aria-label="6-digit code"
      autoFocus
      className={cn(
        "flex h-14 w-full rounded-lg border border-input bg-background text-center font-mono text-2xl tracking-[0.5em] shadow-xs outline-none transition-[color,box-shadow]",
        "placeholder:tracking-normal placeholder:text-muted-foreground",
        "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        "disabled:pointer-events-none disabled:opacity-50",
        "aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
        "dark:bg-input/30",
        // A hair of left padding balances the trailing tracking so the digits
        // sit visually centered.
        "pl-[0.5em]"
      )}
      placeholder="••••••"
    />
  )
})
