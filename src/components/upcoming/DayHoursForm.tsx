"use client"

import { useState } from "react"
import { saveSettings } from "@/app/actions/settings"
import NumberField from "@/components/ui/NumberField"
import SaveState from "@/components/ui/SaveState"
import { useAutosave } from "@/hooks/useAutosave"
import type { UserSettings } from "@/lib/userSettings"
import { useT } from "@/lib/i18n/client"

/** In minutes. Undefined when no day has that many hours. */
function read(typed: string): number | undefined {
  const hours = Number(typed)
  return typed && hours >= 0 && hours <= 24 ? Math.round(hours * 60) : undefined
}

interface DayHoursFormProps {
  /** Sunday first. */
  dayMinutes: number[]
  onChange: (dayMinutes: number[]) => void
}

/** How much time there is for tasks on each day of the week. Saved while it is changed. */
export default function DayHoursForm({ dayMinutes, onChange }: DayHoursFormProps) {
  const t = useT()
  const [typed, setTyped] = useState(() => dayMinutes.map((m) => String(Math.round((m / 60) * 100) / 100)))
  const saving = useAutosave<Pick<UserSettings, "dayMinutes">>({ dayMinutes }, saveSettings)

  const change = (day: number, text: string) => {
    setTyped(typed.map((other, i) => (i === day ? text : other)))
    const minutes = read(text)
    if (minutes !== undefined) onChange(dayMinutes.map((other, i) => (i === day ? minutes : other)))
  }

  return (
    <div className="space-y-2">
      {dayMinutes.map((_, day) => (
        <NumberField
          key={day}
          label={t.weekday(day)}
          value={typed[day]}
          onChange={(text) => change(day, text)}
          min={0}
          max={24}
          step={0.5}
          wrong={read(typed[day]) === undefined && t("0 to 24 hours")}
          unit={dayMinutes[day] === 0 ? t("hours, a day off") : t("hours")}
        />
      ))}
      <SaveState {...saving} wrong={typed.some((hours) => read(hours) === undefined) ? t("One of these is not saved.") : ""} />
    </div>
  )
}
