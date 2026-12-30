"use client"

import { useMemo, useRef, useState } from "react"
import {
  HORIZON_ORDER,
  HORIZON_LABELS,
  HORIZON_ICONS,
  type DateHorizon,
} from "@/lib/dateHorizon"
import { horizonCounts } from "@/lib/taskFilters"
import { isTerminalStatus } from "@/lib/taskConstants"
import type { Task, ListSummary, SavedFilterSummary } from "@/types/task"
import { useT } from "@/lib/i18n/client"

/** Asked for less often than the rest, and there when they are. */
const FAR: DateHorizon[] = ["thisMonth", "nextMonth", "thisYear", "nextYear"]

/** The button at the end of a list or view. With a mouse it is there when it is pointed at. */
const ASIDE =
  "shrink-0 min-w-6 px-2.5 py-1.5 rounded text-sm text-gray-600 hover:text-gray-900 bg-white beside:absolute beside:right-1 beside:shadow-sm beside:opacity-0 beside:group-hover:opacity-100 focus:opacity-100"

type SaveResult = { success?: boolean; error?: string } | undefined

interface SmartListSidebarProps {
  tasks: Task[]
  /** Client-side "now"; null until mounted (counts hidden until then). */
  now: Date | null
  activeHorizon: DateHorizon
  onSelectHorizon: (horizon: DateHorizon) => void
  lists: ListSummary[]
  /** undefined = all lists; null = Inbox; string = that list. */
  activeListId: string | null | undefined
  onSelectList: (listId: string | null) => void
  onCreateList: (name: string) => void
  onEditList: (list: ListSummary) => void
  savedFilters: SavedFilterSummary[]
  /** Id of the saved view whose query matches the current URL, or null. */
  activeSavedId: string | null
  /** Save the current view under a name; resolves to the action result. */
  onSaveFilter: (name: string) => Promise<SaveResult>
  onApplyFilter: (query: string) => void
  onDeleteFilter: (id: string) => void
}

/**
 * Left rail: date smart lists (with live counts) plus the user's Lists (Inbox +
 * custom lists). Selecting either drives the URL via the workspace, so views are
 * shareable links.
 */
export default function SmartListSidebar({
  tasks,
  now,
  activeHorizon,
  onSelectHorizon,
  lists,
  activeListId,
  onSelectList,
  onCreateList,
  onEditList,
  savedFilters,
  activeSavedId,
  onSaveFilter,
  onApplyFilter,
  onDeleteFilter,
}: SmartListSidebarProps) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState("")
  // Set when Enter/Escape resolves the input, so the unmount blur that follows
  // doesn't re-submit (real browsers fire blur on unmount; jsdom does not).
  const resolvedRef = useRef(false)

  // "Save current view" inline input (mirrors the Lists add-input).
  const [savingView, setSavingView] = useState(false)
  const [viewName, setViewName] = useState("")
  const [saveError, setSaveError] = useState<string | null>(null)
  const savedResolvedRef = useRef(false)
  // Guards against concurrent saves (a held/double Enter fires keydown repeatedly
  // while the async save is still in flight).
  const submittingRef = useRef(false)

  const submitSaveView = async () => {
    if (submittingRef.current) return
    const name = viewName.trim()
    if (!name) {
      setSavingView(false)
      setSaveError(null)
      return
    }
    submittingRef.current = true
    try {
      const res = await onSaveFilter(name)
      if (res?.error) {
        // Keep the input open so the name can be corrected. The Enter that got us
        // here armed savedResolvedRef to suppress the unmount-blur — but there's no
        // unmount on error, so clear it or the next real blur-to-save is swallowed.
        setSaveError(res.error)
        savedResolvedRef.current = false
        return
      }
      setViewName("")
      setSaveError(null)
      setSavingView(false)
    } finally {
      submittingRef.current = false
    }
  }

  const counts = useMemo(
    () => (now ? horizonCounts(tasks, now) : null),
    [tasks, now]
  )

  // Open (non-terminal) task counts per list, computed client-side so they stay
  // live with optimistic updates.
  const listCounts = useMemo(() => {
    const map = new Map<string, number>()
    let inbox = 0
    for (const task of tasks) {
      if (isTerminalStatus(task.status)) continue
      if (task.listId == null) inbox++
      else map.set(task.listId, (map.get(task.listId) ?? 0) + 1)
    }
    return { map, inbox }
  }, [tasks])

  const submitNewList = () => {
    const name = newName.trim()
    if (name) onCreateList(name)
    setNewName("")
    setAdding(false)
  }

  const rowClass = (active: boolean) =>
    `flex items-center gap-2 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition ${
      active ? "bg-primary-600 text-white" : "text-gray-700 hover:bg-gray-100"
    }`

  const [showAll, setShowAll] = useState(false)
  const horizons = HORIZON_ORDER.filter((h) => showAll || h === activeHorizon || !FAR.includes(h))
  const list = lists.find((l) => l.id === activeListId)
  const shown = [
    activeHorizon !== "all" && t(HORIZON_LABELS[activeHorizon]),
    activeListId === null ? t("Inbox") : list?.name,
  ].filter(Boolean)

  return (
    <nav aria-label={t("Smart lists")} className="beside:w-56 beside:flex-shrink-0">
      {/* On a phone it is one line until it is asked for: the tasks are what people came for. */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="beside:hidden w-full flex items-center justify-between px-4 py-2.5 bg-white border border-gray-200 rounded-lg text-gray-900"
      >
        <span className="font-medium truncate">{shown.join(", ") || t("All tasks")}</span>
        <span aria-hidden="true" className="text-gray-600">
          {open ? "▴" : "▾"}
        </span>
      </button>
      <div
        className={`${open ? "flex" : "hidden"} beside:flex flex-col gap-1 mt-2 beside:mt-0 p-2 beside:p-0 bg-white beside:bg-transparent border border-gray-200 beside:border-0 rounded-lg beside:sticky beside:top-20`}
        // Chosen, on a phone: back to the tasks.
        onClick={(e) => {
          if ((e.target as Element).closest("[data-view]")) setOpen(false)
        }}
      >
        {/* Date horizons */}
        {horizons.map((horizon) => {
          const active = horizon === activeHorizon
          const count = counts?.[horizon]
          return (
            <button
              key={horizon}
              data-view
              type="button"
              onClick={() => onSelectHorizon(horizon)}
              aria-current={active ? "page" : undefined}
              className={rowClass(active)}
            >
              <span aria-hidden="true">{HORIZON_ICONS[horizon]}</span>
              <span className="flex-1 text-left">{t(HORIZON_LABELS[horizon])}</span>
              {count != null && count > 0 && (
                <span
                  className={`text-xs px-1.5 py-0.5 rounded-full tabular-nums ${
                    active ? "bg-primary-700 text-white" : "bg-gray-200 text-gray-600"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          )
        })}

        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          aria-expanded={showAll}
          className="px-3 py-1.5 text-left text-sm text-gray-600 hover:text-gray-900"
        >
          {t(showAll ? "Fewer dates" : "More dates")}
        </button>

        {/* Lists */}
        <div className="flex items-center justify-between mt-4 mb-1 px-3">
          <span className="text-sm font-medium text-gray-700">
            {t("Lists")}
          </span>
          <button
            type="button"
            onClick={() => {
              resolvedRef.current = false
              setAdding((v) => !v)
            }}
            aria-label={t("New list")}
            className="w-8 h-8 -my-2 -mr-2 text-gray-400 hover:text-primary-600 text-lg leading-none"
          >
            +
          </button>
        </div>

        {/* Inbox */}
        <button
          type="button"
          data-view
          onClick={() => onSelectList(null)}
          aria-current={activeListId === null ? "page" : undefined}
          className={rowClass(activeListId === null)}
        >
          <span aria-hidden="true">📥</span>
          <span className="flex-1 text-left">{t("Inbox")}</span>
          {listCounts.inbox > 0 && (
            <span
              className={`text-xs px-1.5 py-0.5 rounded-full tabular-nums ${
                activeListId === null ? "bg-primary-700 text-white" : "bg-gray-200 text-gray-600"
              }`}
            >
              {listCounts.inbox}
            </span>
          )}
        </button>

        {lists.map((list) => {
          const active = activeListId === list.id
          const count = listCounts.map.get(list.id) ?? 0
          return (
            <div key={list.id} className="group relative flex items-center">
              <button
                type="button"
                data-view
                onClick={() => onSelectList(list.id)}
                aria-current={active ? "page" : undefined}
                className={`${rowClass(active)} flex-1 min-w-0`}
              >
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: list.color || "#9ca3af" }}
                />
                <span className="flex-1 text-left truncate">{list.name}</span>
                {count > 0 && (
                  <span
                    className={`text-xs px-1.5 py-0.5 rounded-full tabular-nums ${
                      active ? "bg-primary-700 text-white" : "bg-gray-200 text-gray-600"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onEditList(list)}
                aria-label={t("Edit list {name}", { name: list.name })}
                className={ASIDE}
              >
                ⋯
              </button>
            </div>
          )
        })}

        {adding && (
          <input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                resolvedRef.current = true
                submitNewList()
              }
              if (e.key === "Escape") {
                resolvedRef.current = true
                setNewName("")
                setAdding(false)
              }
            }}
            onBlur={() => {
              if (!resolvedRef.current) submitNewList()
              resolvedRef.current = false
            }}
            placeholder={t("List name…")}
            aria-label={t("New list name")}
            className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
          />
        )}

        {/* Saved views */}
        <div className="flex items-center justify-between mt-4 mb-1 px-3">
          <span className="text-sm font-medium text-gray-700">
            {t("Saved|views")}
          </span>
          <button
            type="button"
            onClick={() => {
              savedResolvedRef.current = false
              setSaveError(null)
              setViewName("")
              setSavingView((v) => !v)
            }}
            aria-label={t("Save current view")}
            title={t("Save the current filters as a view")}
            className="w-8 h-8 -my-2 -mr-2 text-gray-400 hover:text-primary-600 text-lg leading-none"
          >
            +
          </button>
        </div>

        {savedFilters.length === 0 && !savingView && (
          <p className="px-3 text-xs text-gray-400">
            {t("Filter your tasks, then save the view.")}
          </p>
        )}

        {savedFilters.map((f) => {
          const active = f.id === activeSavedId
          return (
            <div key={f.id} className="group relative flex items-center">
              <button
                type="button"
                data-view
                onClick={() => onApplyFilter(f.query)}
                aria-current={active ? "page" : undefined}
                className={`${rowClass(active)} flex-1 min-w-0`}
              >
                <span aria-hidden="true">⭐</span>
                <span className="flex-1 text-left truncate">{f.name}</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteFilter(f.id)}
                aria-label={t("Delete saved view {name}", { name: f.name })}
                className={ASIDE}
              >
                ✕
              </button>
            </div>
          )
        })}

        {savingView && (
          <div className="flex flex-col gap-1">
            <input
              autoFocus
              value={viewName}
              onChange={(e) => {
                setViewName(e.target.value)
                if (saveError) setSaveError(null)
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  savedResolvedRef.current = true
                  submitSaveView()
                }
                if (e.key === "Escape") {
                  savedResolvedRef.current = true
                  setViewName("")
                  setSaveError(null)
                  setSavingView(false)
                }
              }}
              onBlur={() => {
                if (!savedResolvedRef.current) submitSaveView()
                savedResolvedRef.current = false
              }}
              placeholder={t("View name…")}
              aria-label={t("Saved view name")}
              className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
            />
            {saveError && (
              <span className="px-3 text-xs text-danger-600">{t.said(saveError)}</span>
            )}
          </div>
        )}
      </div>
    </nav>
  )
}
