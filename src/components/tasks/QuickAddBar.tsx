"use client"

import { useCallback, useMemo, useRef, useState } from "react"
import { createTask } from "@/app/actions/tasks"
import { answered } from "@/lib/answered"
import { dispatchTaskUpdate } from "@/lib/taskEvents"
import { parseQuickAdd, hasDateHint } from "@/lib/quickAddParser"
import { simply } from "@/lib/recurrence"
import type { ListSummary } from "@/types/task"
import { useT } from "@/lib/i18n/client"

interface QuickAddBarProps {
  /** Called after a task is created so the workspace can refresh. */
  onCreated?: () => void
  /** When set (a list is being viewed), new quick-adds go into that list. */
  listId?: string | null
  /** The user's lists, for "~name". */
  lists?: ListSummary[]
  /** For what names no date of its own, as yyyy-mm-dd: it would vanish from a page about one day. */
  defaultDate?: string
}

const PRIORITY_CHIP: Record<string, string> = {
  high: "bg-danger-100 text-danger-700",
  medium: "bg-warning-100 text-warning-700",
  low: "bg-primary-100 text-primary-700",
  none: "bg-gray-100 text-gray-600",
}

const NO_LISTS: ListSummary[] = []

export default function QuickAddBar({ onCreated, listId, lists = NO_LISTS, defaultDate }: QuickAddBarProps) {
  const t = useT()
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // Synchronous in-flight guard: `busy` is async React state, so two Enter
  // keydowns in the same tick could both pass a `busy` check and double-create.
  const inFlight = useRef(false)

  // Live, instant preview of what the deterministic parser sees as you type.
  const read = useCallback((line: string) => parseQuickAdd(line, new Date(), lists.map((l) => l.name)), [lists])
  const preview = useMemo(() => read(value), [read, value])
  const willAskAI = !preview.matchedDate && hasDateHint(preview.title)
  const previewDate = preview.dueDate ?? (willAskAI ? undefined : defaultDate)

  const submit = async () => {
    const raw = value.trim()
    if (!raw || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError("")
    try {
      const parsed = read(raw)
      let title = parsed.title
      let dueDate = parsed.dueDate

      // AI date fallback: only when we found no date but the text looks like it
      // names one. Any failure (no provider, network, bad reply) is non-fatal —
      // we still create the task, just without the AI-resolved date.
      if (!parsed.matchedDate && hasDateHint(parsed.title)) {
        try {
          const res = await fetch("/api/ai/quick-add", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: parsed.title }),
          })
          if (res.ok) {
            const data = await res.json()
            if (typeof data.title === "string" && data.title.trim()) title = data.title.trim()
            if (typeof data.dueDate === "string") dueDate = data.dueDate
          }
        } catch {
          /* keep the deterministic result */
        }
      }

      if (!title) return

      dueDate ??= defaultDate
      if (parsed.time && !dueDate) title += ` ${parsed.time}` // no day to be told on
      const result = await answered(
        createTask({
          title,
          dueDate,
          tags: parsed.tags,
          priority: parsed.priority,
          listId: lists.find((l) => l.name === parsed.list)?.id ?? listId ?? undefined,
          timeEstimateMin: parsed.minutes,
          recurrence: parsed.repeat && {
            ...simply(parsed.repeat),
            interval: parsed.interval ?? 1,
            byWeekday: parsed.byWeekday ?? [],
          },
          // A task has a day and no hour, so the hour is when to be told.
          reminders: parsed.time && dueDate ? [new Date(`${dueDate}T${parsed.time}`).toISOString()] : undefined,
        }),
      )

      if (result.error !== undefined) {
        setError(result.error)
        return
      }

      setValue("")
      dispatchTaskUpdate("task-created", result.task)
      onCreated?.()
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
      <div className="flex gap-2">
        <input
          id="quick-add"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              submit()
            }
          }}
          readOnly={busy} // disabled, it would lose the focus, and the next task be typed nowhere
          aria-label={t("Quick add a task")}
          aria-busy={busy}
          placeholder={t("Add a task, e.g. Pay rent tomorrow 9am 15m #home !high")}
          className="flex-1 min-w-0 px-3 py-2 text-sm text-ellipsis border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700 placeholder:text-gray-400 read-only:opacity-50"
        />
        <button
          type="button"
          onClick={submit}
          disabled={busy || !value.trim()}
          className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition whitespace-nowrap"
        >
          {t(busy ? "Adding…" : "Add")}
        </button>
      </div>

      {/* Live preview of the parsed tokens. */}
      {value.trim() && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" aria-hidden="true">
          <span className="text-gray-400">→</span>
          <span className="font-medium text-gray-700">{preview.title || t("(no title yet)")}</span>
          {previewDate && (
            <span className="rounded-full bg-primary-50 px-2 py-0.5 text-primary-700">
              📅 {t.day(previewDate)}
            </span>
          )}
          {!previewDate && willAskAI && (
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-500">
              📅 {t("AI will read the date")}
            </span>
          )}
          {[
            preview.time && `🔔 ${preview.time}`,
            preview.minutes && `⏱ ${t.minutes(preview.minutes)}`,
            preview.repeat && `🔁 ${t.repeat({ ...preview, freq: preview.repeat })}`,
            preview.list && `📁 ${preview.list}`,
          ].map(
            (said) =>
              said && (
                <span key={said} className="rounded-full bg-primary-50 px-2 py-0.5 text-primary-700">
                  {said}
                </span>
              ),
          )}
          {preview.priority && (
            <span
              className={`rounded-full px-2 py-0.5 ${PRIORITY_CHIP[preview.priority] ?? "bg-gray-100 text-gray-600"}`}
            >
              !{preview.priority}
            </span>
          )}
          {preview.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">
              #{tag}
            </span>
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-600">
          {t.said(error)}
        </p>
      )}
    </div>
  )
}
