"use client"

import { useState } from "react"
import { saveSettings } from "@/app/actions/settings"
import NumberField from "@/components/ui/NumberField"
import SaveState from "@/components/ui/SaveState"
import { useAutosave } from "@/hooks/useAutosave"
import { FOCUS_MAX, type UserSettings } from "@/lib/userSettings"
import { useT } from "@/lib/i18n/client"

type Key = keyof typeof FOCUS_MAX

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
  settings: UserSettings
  onChange?: (settings: UserSettings) => void
}

/** How long sessions are, and how much is enough for a day. Saved while it is changed. */
export default function FocusSettingsForm({ settings: fromServer, onChange }: FocusSettingsFormProps) {
  const t = useT()
  const [settings, setSettings] = useState(fromServer)
  const [typed, setTyped] = useState(
    () => Object.fromEntries(FIELDS.map(([key]) => [key, String(fromServer[key] ?? "")])) as Record<Key, string>,
  )
  const saving = useAutosave<UserSettings>(settings, saveSettings)

  const change = (key: Key, text: string) => {
    setTyped({ ...typed, [key]: text })
    const value = read(key, text)
    if (value === undefined) return
    const next = { ...settings, [key]: value }
    setSettings(next)
    onChange?.(next)
  }

  const isWrong = (key: Key) => read(key, typed[key]) === undefined
  const goal = settings.focusGoalMin

  return (
    <div className="space-y-3">
      {FIELDS.map(([key, label]) => (
        <NumberField
          key={key}
          label={t(label)}
          value={typed[key]}
          onChange={(text) => change(key, text)}
          min={1}
          max={FOCUS_MAX[key]}
          wrong={isWrong(key) && t("1 to {max} minutes", { max: FOCUS_MAX[key] })}
          unit={
            key !== "focusGoalMin" ? t("minutes") : goal ? t("minutes, or {time}", { time: t.minutes(goal) }) : t("minutes, or empty for no goal")
          }
        />
      ))}
      <SaveState {...saving} wrong={FIELDS.some(([key]) => isWrong(key)) ? t("One of these is not saved.") : ""} />
    </div>
  )
}
