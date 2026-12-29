"use client"

import { format } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import type { Translator } from "@/lib/i18n"
import { useT } from "@/lib/i18n/client"

interface TaskReminderFieldsProps {
  reminders: string[] // ISO instants ("…Z")
  onChange: (reminders: string[]) => void
  /** A time typed but not added yet. Held by the form, so that saving can include it. */
  draft: string
  onDraftChange: (draft: string) => void
}

/**
 * The reminders plus the time still in the input, if it holds one.
 *
 * The input speaks the browser's wall clock and names no zone. Sent like that,
 * "2026-12-30T09:00" is read in the SERVER's zone — UTC in the Docker image — so
 * the reminder moved by the user's offset, and moved again on every later save.
 * It becomes an instant here, and nothing past this point holds anything else.
 */
export function withDraft(reminders: string[], draft: string): string[] {
  const at = new Date(draft)
  if (Number.isNaN(at.getTime())) return reminders
  return Array.from(new Set([...reminders, at.toISOString()]))
}

/** An instant on the user's own clock: "Wed, Dec 30, 09:00", and with the year if it is another. */
function onUsersClock(iso: string, t: Translator): string {
  const at = new Date(iso)
  const year = at.getFullYear() === new Date().getFullYear() ? "" : ` ${at.getFullYear()}`
  return `${t.day(localDayKey(at))}${year}, ${format(at, "HH:mm")}`
}

/** Add/remove absolute reminder times for a task (shared by the create/edit forms). */
export default function TaskReminderFields({
  reminders,
  onChange,
  draft,
  onDraftChange,
}: TaskReminderFieldsProps) {
  const t = useT()
  const add = () => {
    onChange(withDraft(reminders, draft))
    onDraftChange("")
  }

  return (
    <div>
      <label htmlFor="reminder-time" className="block text-sm font-medium text-gray-700 mb-2">
        {t("Reminders")}
      </label>

      {reminders.length > 0 && (
        <ul className="space-y-1 mb-2">
          {reminders.map((r, i) => (
            <li key={r} className="flex items-center gap-2 text-sm text-gray-700">
              <span className="flex-1">🔔 {onUsersClock(r, t)}</span>
              <button
                type="button"
                onClick={() => onChange(reminders.filter((_, j) => j !== i))}
                aria-label={t("Remove reminder {when}", { when: onUsersClock(r, t) })}
                className="text-gray-400 hover:text-danger-600 text-xs"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        <input
          id="reminder-time"
          type="datetime-local"
          // Without it the year takes six digits, and "202660" is no date at all.
          max="9999-12-31T23:59"
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          aria-label={t("Reminder time")}
          className="flex-1 px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700"
        />
        <button
          type="button"
          onClick={add}
          disabled={!draft}
          aria-label={t("Add reminder")}
          className="px-3 py-1.5 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition"
        >
          {t("Add")}
        </button>
      </div>
    </div>
  )
}
