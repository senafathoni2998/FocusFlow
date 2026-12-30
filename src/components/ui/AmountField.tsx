"use client"

import { twoWays } from "@/lib/amounts"
import { useT } from "@/lib/i18n/client"

interface AmountFieldProps {
  id: string
  label: string
  /** As it was typed: see readNumber. */
  value: string
  onChange: (typed: string) => void
  required?: boolean
  autoFocus?: boolean
}

/**
 * How much of something, as the reader writes it. Not of type "number", for which
 * "10.000" is 10 and "2.500.000" is two and a half.
 */
export default function AmountField({ id, label, onChange, ...input }: AmountFieldProps) {
  const t = useT()
  const unclear = twoWays(input.value, t)
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-2">{label}</label>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={unclear ? `${id}-says` : undefined}
        className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
        {...input}
      />
      {unclear && (
        <p id={`${id}-says`} role="status" className="mt-1 text-sm text-danger-700">
          {unclear}
        </p>
      )}
    </div>
  )
}
