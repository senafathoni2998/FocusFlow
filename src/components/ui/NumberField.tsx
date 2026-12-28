import { useId } from "react"

interface NumberFieldProps {
  label: string
  /** As it was typed: on the way from 25 to 45 there is nothing, and a 4. */
  value: string
  onChange: (typed: string) => void
  /** What the number is of. */
  unit: string
  /** What it can be, when this is something else. */
  wrong?: string | false
  min: number
  max: number
  step?: number
}

/** One number on a line of its own, as in a list of settings. */
export default function NumberField({ label, value, onChange, unit, wrong, min, max, step }: NumberFieldProps) {
  const id = useId()
  return (
    <div className="grid grid-cols-[7rem_5.5rem_1fr] items-center gap-3 text-sm">
      <label htmlFor={id} className="text-gray-700">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!wrong}
        aria-describedby={`${id}-says`}
        className="w-full px-3 py-2 text-gray-800 bg-white border border-gray-300 aria-[invalid=true]:border-danger-500 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
      />
      <span id={`${id}-says`} className={wrong ? "text-danger-700" : "text-gray-600"}>
        {wrong || unit}
      </span>
    </div>
  )
}
