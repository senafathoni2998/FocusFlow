"use client"

import { useId, useState } from "react"
import { saveFocusSettings } from "@/app/actions/settings"
import SaveState from "@/components/ui/SaveState"
import { useAutosave } from "@/hooks/useAutosave"
import { formatMinutes } from "@/lib/duration"
import { FOCUS_MAX, type FocusSettings } from "@/lib/focusSettings"

type Key = keyof FocusSettings

const FIELDS: [Key, string][] = [
  ["focusMin", "Focus"],
  ["shortBreakMin", "Short break"],
  ["longBreakMin", "Long break"],
  ["focusGoalMin", "Focus in a day"],
]

/** Undefined when it is not a number of minutes that this can be. */
function read(key: Key, typed: string): number | null | undefined {
  if (!typed && key === "focusGoalMin") return null
  const n = Number(typed)
  return typed && Number.isInteger(n) && n >= 1 && n <= FOCUS_MAX[key] ? n : undefined
}

interface FocusSettingsFormProps {
  settings: FocusSettings
  onChange?: (settings: FocusSettings) => void
}

/** How long sessions are, and how much is enough for a day. Saved while it is changed. */
export default function FocusSettingsForm({ settings: fromServer, onChange }: FocusSettingsFormProps) {
  const id = useId()
  const [settings, setSettings] = useState(fromServer)
  // Apart from what they come to: on the way from 25 to 45 there is nothing, and a 4.
  const [typed, setTyped] = useState(
    () => Object.fromEntries(FIELDS.map(([key]) => [key, String(fromServer[key] ?? "")])) as Record<Key, string>,
  )
  const saving = useAutosave(settings, saveFocusSettings)

  const change = (key: Key, text: string) => {
    setTyped({ ...typed, [key]: text })
    const value = read(key, text)
    if (value === undefined) return
    const next = { ...settings, [key]: value }
    setSettings(next)
    onChange?.(next)
  }

  const isWrong = (key: Key) => read(key, typed[key]) === undefined
  const wrong = FIELDS.some(([key]) => isWrong(key))

  return (
    <div>
      <div className="space-y-3">
        {FIELDS.map(([key, label]) => (
          <div key={key} className="grid grid-cols-[7rem_5.5rem_1fr] items-center gap-3 text-sm">
            <label htmlFor={`${id}-${key}`} className="text-gray-700">
              {label}
            </label>
            <input
              id={`${id}-${key}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={FOCUS_MAX[key]}
              value={typed[key]}
              onChange={(e) => change(key, e.target.value)}
              aria-invalid={isWrong(key)}
              aria-describedby={`${id}-${key}-says`}
              className="w-full px-3 py-2 text-gray-800 bg-white border border-gray-300 aria-[invalid=true]:border-danger-500 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
            />
            <span id={`${id}-${key}-says`} className={isWrong(key) ? "text-danger-700" : "text-gray-600"}>
              {isWrong(key)
                ? `1 to ${FOCUS_MAX[key]} minutes`
                : key !== "focusGoalMin"
                  ? "minutes"
                  : settings.focusGoalMin
                    ? `minutes, or ${formatMinutes(settings.focusGoalMin)}`
                    : "minutes, or empty for no goal"}
            </span>
          </div>
        ))}
      </div>
      <SaveState {...saving} wrong={wrong ? "One of these is not saved." : ""} className="mt-3" />
    </div>
  )
}
