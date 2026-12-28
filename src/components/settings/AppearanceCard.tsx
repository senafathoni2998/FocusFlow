"use client"

import { useState } from "react"
import Card from "@/components/ui/Card"

const THEMES = [
  ["", "Like this device"],
  ["light", "Light"],
  ["dark", "Dark"],
]

/** Light or dark, for this browser: a phone in bed is not the screen at work. */
export default function AppearanceCard({ theme: fromServer = "" }: { theme?: string }) {
  const [theme, setTheme] = useState(fromServer)

  const choose = (next: string) => {
    setTheme(next)
    document.cookie = `theme=${next}; path=/; max-age=${next ? 400 * 86_400 : 0}; samesite=lax`
    if (next) document.documentElement.dataset.theme = next
    else delete document.documentElement.dataset.theme
  }

  return (
    <Card className="mt-6 p-6">
      <fieldset>
        <legend className="text-lg font-semibold text-gray-900">Appearance</legend>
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
              {label}
            </label>
          ))}
        </div>
      </fieldset>
    </Card>
  )
}
