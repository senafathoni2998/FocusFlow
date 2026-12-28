"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Card from "@/components/ui/Card"
import { useT } from "@/lib/i18n/client"

const THEMES = [
  ["", "Like this device"],
  ["light", "Light"],
  ["dark", "Dark"],
]

/** Kept by this browser for a year. Nothing: as on the device. */
const keep = (name: string, value: string) =>
  (document.cookie = `${name}=${value}; path=/; max-age=${value ? 400 * 86_400 : 0}; samesite=lax`)

/** How this browser shows it: a phone in bed is not the screen at work. */
export default function AppearanceCard({ theme: fromServer = "", language = "" }: { theme?: string; language?: string }) {
  const router = useRouter()
  const t = useT()
  const [theme, setTheme] = useState(fromServer)
  const [speaks, setSpeaks] = useState(language)

  const choose = (next: string) => {
    setTheme(next)
    keep("theme", next)
    if (next) document.documentElement.dataset.theme = next
    else delete document.documentElement.dataset.theme
  }

  return (
    <Card className="mt-6 p-6">
      <fieldset>
        <legend className="text-lg font-semibold text-gray-900">{t("Appearance")}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {THEMES.map(([value, label]) => (
            <label
              key={value}
              className="px-4 py-2 text-sm text-gray-700 border border-gray-300 rounded-lg cursor-pointer has-[:checked]:border-primary-600 has-[:checked]:bg-primary-50 has-[:checked]:text-primary-800 has-[:focus-visible]:ring-2 ring-primary-500"
            >
              <input
                type="radio"
                name="theme"
                value={value}
                checked={theme === value}
                onChange={() => choose(value)}
                className="sr-only"
              />
              {t(label)}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mt-4 block text-sm text-gray-700">
        {t("Language")}
        <select
          value={speaks}
          onChange={(e) => {
            setSpeaks(e.target.value)
            keep("lang", e.target.value)
            router.refresh()
          }}
          className="mt-1 block rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-800"
        >
          <option value="">{t("Like this device")}</option>
          {/* Each in its own, for whoever ended up in the other. */}
          <option value="en">English</option>
          <option value="id">Bahasa Indonesia</option>
        </select>
      </label>
    </Card>
  )
}
