"use client"

import { Label } from "@/components/ui/label"
import { Radio, RadioGroup } from "@/components/ui/radio-group"
import { cn } from "@/lib/utils"

export type PaymentChoice = "paid" | "pay_later"

const OPTIONS: {
  value: PaymentChoice
  label: string
  hint: string
}[] = [
  {
    value: "paid",
    label: "Paid",
    hint: "A secretary will confirm your payment.",
  },
  {
    value: "pay_later",
    label: "Pay later",
    hint: "Settle it with your group servant.",
  },
]

export function PaymentChoiceField({
  value,
  onChange,
  idPrefix,
}: {
  value: PaymentChoice
  onChange: (value: PaymentChoice) => void
  idPrefix: string
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">Payment</legend>
      <RadioGroup
        value={value}
        onValueChange={(next) => onChange(next as PaymentChoice)}
        className="grid gap-2"
      >
        {OPTIONS.map((option) => {
          const id = `${idPrefix}-${option.value}`
          const selected = value === option.value

          return (
            <Label
              key={option.value}
              htmlFor={id}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors",
                selected
                  ? "border-primary bg-primary/5"
                  : "border-input hover:bg-muted/50"
              )}
            >
              <Radio id={id} value={option.value} className="mt-0.5" />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-medium">{option.label}</span>
                <span className="text-xs font-normal text-muted-foreground">
                  {option.hint}
                </span>
              </span>
            </Label>
          )
        })}
      </RadioGroup>
    </fieldset>
  )
}
