"use client"

import { useEffect, useRef, useState } from "react"
import type { TaskFilters, SortKey } from "@/lib/taskFilters"
import type { TagSummary } from "@/types/task"
import { useT } from "@/lib/i18n/client"

export type ViewMode = "board" | "list" | "calendar" | "matrix"

const VIEW_MODES: ViewMode[] = ["board", "list", "calendar", "matrix"]

const STATUS_OPTIONS = [
  { value: "todo", label: "To Do" },
  { value: "in-progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
  { value: "wont-do", label: "Won't do" },
]

const PRIORITY_OPTIONS = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
  { value: "none", label: "None" },
]

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "manual", label: "Manual" },
  { value: "due", label: "Due date" },
  { value: "priority", label: "Priority" },
  { value: "title", label: "Title" },
]

interface FilterBarProps {
  filters: TaskFilters
  view: ViewMode
  onChange: (patch: Partial<TaskFilters>) => void
  onViewChange: (view: ViewMode) => void
  allTags: TagSummary[]
  onEditTag?: (tag: TagSummary) => void
}

const toYMD = (d?: Date | null): string =>
  d
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`
    : ""

const fromYMD = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

export default function FilterBar({ filters, view, onChange, onViewChange, allTags, onEditTag }: FilterBarProps) {
  const t = useT()
  const toggle = (arr: string[], v: string) =>
    arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]

  // The search box used to be fully controlled by `filters.query`, which comes from
  // useSearchParams and is only ever written via router.replace inside a transition.
  // React restores the input's pre-keystroke value after flushing the sync lane, so
  // characters typed before the RSC round-trip landed were dropped — typing "report"
  // could end up as ?q=t. Keeping a local draft puts every keystroke on the sync
  // lane and pushes to the URL on a debounce instead.
  const [draftQuery, setDraftQuery] = useState(filters.query)
  const committedQuery = useRef(filters.query)

  // Adopt external changes (Saved View applied, back/forward) without clobbering
  // what the user is mid-way through typing.
  useEffect(() => {
    if (filters.query !== committedQuery.current) {
      committedQuery.current = filters.query
      setDraftQuery(filters.query)
    }
  }, [filters.query])

  useEffect(() => {
    if (draftQuery === committedQuery.current) return
    const wait = setTimeout(() => {
      committedQuery.current = draftQuery
      onChange({ query: draftQuery })
    }, 300)
    return () => clearTimeout(wait)
  }, [draftQuery, onChange])

  const [open, setOpen] = useState(false)
  const active =
    filters.statuses.length + filters.priorities.length + filters.tags.length + (filters.custom ? 1 : 0)

  return (
    <div className="mb-4">
    <div className="flex flex-wrap items-center gap-2">
      {/* View switcher */}
      <div className="inline-flex rounded-lg border border-gray-200 overflow-hidden">
        {VIEW_MODES.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => onViewChange(v)}
            className={`px-3 py-1.5 text-sm capitalize ${
              view === v
                ? "bg-primary-600 text-white"
                : "bg-white text-gray-700 hover:bg-gray-50"
            }`}
          >
            {t(`${v}|view`)}
          </button>
        ))}
      </div>

      {/* Search */}
      <input
        type="search"
        value={draftQuery}
        onChange={(e) => setDraftQuery(e.target.value)}
        placeholder={t("Search tasks…")}
        aria-label={t("Search tasks")}
        className="flex-1 min-w-[9rem] sm:max-w-xs px-3 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700 placeholder:text-gray-500"
      />

      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="task-filters"
        className={`px-3 py-1.5 text-sm rounded-lg border ${
          active ? "border-primary-600 text-primary-800 bg-primary-50" : "border-gray-200 text-gray-700 bg-white hover:bg-gray-50"
        }`}
      >
        {t("Filter")}{active > 0 && ` (${active})`}
      </button>
    </div>

    <div
      id="task-filters"
      className={`${open ? "flex" : "hidden"} flex-wrap items-center gap-x-4 gap-y-2 mt-2 p-3 bg-white border border-gray-200 rounded-lg`}
    >
      {/* Status pills */}
      <div className="flex gap-1">
        {STATUS_OPTIONS.map((o) => {
          const on = filters.statuses.includes(o.value)
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ statuses: toggle(filters.statuses, o.value) })}
              className={`px-2.5 py-1.5 text-xs rounded-lg transition ${
                on ? "bg-primary-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              {t(o.label)}
            </button>
          )
        })}
      </div>

      {/* Priority pills */}
      <div className="flex gap-1">
        {PRIORITY_OPTIONS.map((o) => {
          const on = filters.priorities.includes(o.value)
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ priorities: toggle(filters.priorities, o.value) })}
              className={`px-2.5 py-1.5 text-xs rounded-lg transition ${
                on ? "bg-primary-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
              }`}
            >
              {t(o.label)}
            </button>
          )
        })}
      </div>

      {/* Tag chips */}
      {allTags.length > 0 && (
        <div className="flex gap-1 flex-wrap">
          {allTags.map((tag) => {
            const on = filters.tags.includes(tag.id)
            return (
              <span
                key={tag.id}
                className={`inline-flex items-center rounded-lg text-xs ${
                  on ? "bg-primary-600 text-white" : "bg-gray-100 text-gray-700"
                }`}
              >
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    onChange({
                      tags: on ? filters.tags.filter((id) => id !== tag.id) : [...filters.tags, tag.id],
                    })
                  }
                  className="pl-2.5 pr-1 py-1.5"
                >
                  #{tag.name}
                </button>
                {onEditTag && (
                  <button
                    type="button"
                    onClick={() => onEditTag(tag)}
                    aria-label={t("Edit tag {name}", { name: tag.name })}
                    className="min-w-6 pl-1.5 pr-2.5 py-1.5"
                  >
                    ⋯
                  </button>
                )}
              </span>
            )
          })}
        </div>
      )}

      {/* Sort (board columns are always manually ordered, so sort applies to the list view) */}
      {view === "list" && (
        <select
          value={filters.sort}
          onChange={(e) => onChange({ sort: e.target.value as SortKey })}
          aria-label={t("Sort tasks")}
          className="px-2 py-1.5 text-sm border border-gray-200 rounded-lg text-gray-700 bg-white"
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {t("Sort: {by}", { by: t(o.label) })}
            </option>
          ))}
        </select>
      )}

      {/* Custom date range — board/list only (calendar/matrix group by date themselves) */}
      {(view === "board" || view === "list") && (
        <div className="flex items-center gap-1 text-xs text-gray-500 ml-auto">
          <span className="hidden sm:inline">{t("Range")}</span>
          <input
            type="date"
            value={toYMD(filters.custom?.from)}
            onChange={(e) =>
              onChange({ custom: { from: fromYMD(e.target.value), to: filters.custom?.to ?? null } })
            }
            aria-label={t("Custom range from")}
            className="px-2 py-1 border border-gray-200 rounded text-gray-700"
          />
          <span aria-hidden="true">→</span>
          <input
            type="date"
            value={toYMD(filters.custom?.to)}
            onChange={(e) =>
              onChange({ custom: { from: filters.custom?.from ?? null, to: fromYMD(e.target.value) } })
            }
            aria-label={t("Custom range to")}
            className="px-2 py-1 border border-gray-200 rounded text-gray-700"
          />
        </div>
      )}

      {active > 0 && (
        <button
          type="button"
          onClick={() => onChange({ statuses: [], priorities: [], tags: [], custom: undefined })}
          className="text-sm text-primary-700 hover:underline"
        >
          {t("Clear")}
        </button>
      )}
    </div>
    </div>
  )
}
