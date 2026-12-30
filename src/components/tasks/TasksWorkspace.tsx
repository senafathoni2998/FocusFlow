"use client"

import { useCallback, useMemo, useState } from "react"
import { useRouter, usePathname, useSearchParams } from "next/navigation"
import type { Task, ListSummary, TagSummary, SavedFilterSummary } from "@/types/task"
import type { GoalOption } from "@/types/goal"
import {
  applyFilters,
  type TaskFilters,
  type SortKey,
} from "@/lib/taskFilters"
import { type DateHorizon, isDateHorizon } from "@/lib/dateHorizon"
import { canonicalizeQuery } from "@/lib/savedFilters"
import { isTerminalStatus } from "@/lib/taskConstants"
import { useTaskUpdates } from "@/hooks/useTaskUpdates"
import { useAheadOfServer } from "@/hooks/useAheadOfServer"
import { useToday } from "@/hooks/useToday"
import { answered } from "@/lib/answered"
import { reorderTask, renumberTasks } from "@/app/actions/tasks"
import { createList, deleteList, updateList } from "@/app/actions/lists"
import { createSavedFilter, deleteSavedFilter } from "@/app/actions/savedFilters"
import { deleteTag, updateTag } from "@/app/actions/tags"
import { groupSubtasksByParent, topLevelTasks } from "@/lib/subtasks"
import { dispatchTaskUpdate } from "@/lib/taskEvents"
import { startsLater } from "@/lib/today"
import TaskBoard from "./TaskBoard"
import TaskListView from "./TaskListView"
import TaskCalendarView from "./TaskCalendarView"
import TaskMatrixView from "./TaskMatrixView"
import SmartListSidebar from "./SmartListSidebar"
import FilterBar, { type ViewMode } from "./FilterBar"
import CreateTaskForm from "./CreateTaskForm"
import NameDialog from "./NameDialog"
import QuickAddBar from "./QuickAddBar"
import { rolling } from "@/lib/rolling"
import Modal from "@/components/ui/Modal"
import { useT } from "@/lib/i18n/client"

const SORT_KEYS: SortKey[] = ["manual", "due", "priority", "title"]

const parseLocalDate = (s: string | null): Date | null => {
  if (!s) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const d = new Date(s)
  return isNaN(d.getTime()) ? null : d
}

const toYMD = (d?: Date | null): string | null =>
  d
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`
    : null

/** Derive the full filter + view state from the URL search params. */
function parseState(sp: URLSearchParams): { filters: TaskFilters; view: ViewMode } {
  // Older versions of the Android app save views under their own name for this one.
  const horizonParam = sp.get("horizon") === "next7" ? "next7days" : sp.get("horizon")
  const horizon: DateHorizon = isDateHorizon(horizonParam) ? horizonParam : "all"
  const statuses = (sp.get("status") ?? "").split(",").filter(Boolean)
  const priorities = (sp.get("priority") ?? "").split(",").filter(Boolean)
  const query = sp.get("q") ?? ""
  const sortParam = sp.get("sort") as SortKey | null
  const sort: SortKey = sortParam && SORT_KEYS.includes(sortParam) ? sortParam : "manual"
  const from = parseLocalDate(sp.get("from"))
  const to = parseLocalDate(sp.get("to"))
  const custom = from || to ? { from, to } : undefined
  const viewParam = sp.get("view")
  const view: ViewMode =
    viewParam === "list" || viewParam === "calendar" || viewParam === "matrix"
      ? viewParam
      : "board"
  const listParam = sp.get("list")
  const listId = listParam === "inbox" ? null : listParam ? listParam : undefined
  const tags = (sp.get("tags") ?? "").split(",").filter(Boolean)
  return { filters: { horizon, statuses, priorities, query, sort, custom, listId, tags }, view }
}

interface TasksWorkspaceProps {
  tasks: Task[]
  lists: ListSummary[]
  allTags: TagSummary[]
  goals: GoalOption[]
  savedFilters: SavedFilterSummary[]
  /** What the server takes for today, until the browser has said what it is. */
  serverDay?: string
}

/**
 * The task workspace: a smart-list sidebar + filter bar wrapping switchable
 * views (board / list). All filter/view state is mirrored to the URL, so each
 * smart list is a shareable, refresh-surviving link. Optimistic task state and
 * AI-driven refresh are owned here and shared by every view.
 */
export default function TasksWorkspace({
  tasks,
  lists,
  allTags,
  goals,
  savedFilters = [],
  serverDay,
}: TasksWorkspaceProps) {
  const router = useRouter()
  const t = useT()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const [localTasks, setLocalTasks, settle] = useAheadOfServer(tasks)
  // Client-only "now" so SSR stays deterministic (see `visible` below).
  const today = useToday()
  const now = useMemo(() => (today ? new Date() : null), [today])
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [editing, setEditing] = useState<({ what: "list" | "tag" } & ListSummary) | null>(null)

  useTaskUpdates(({ task }) => {
    if (task?.by === "board") return // that is from here, and seen to
    setIsRefreshing(true)
    router.refresh()
    setTimeout(() => setIsRefreshing(false), 600)
  }, [router])

  const { filters, view } = useMemo(
    () => parseState(new URLSearchParams(searchParams.toString())),
    [searchParams]
  )

  // Canonical form of the current view's query — used to save it and to highlight
  // the matching saved view. Matches the server's canonicalization exactly.
  const currentQuery = useMemo(
    () => canonicalizeQuery(searchParams.toString()),
    [searchParams]
  )
  const activeSavedId = useMemo(
    () => savedFilters.find((f) => f.query === currentQuery)?.id ?? null,
    [savedFilters, currentQuery]
  )

  // Subtasks (tasks with a parent) never appear as top-level cards; they surface
  // inside their parent. Views operate on top-level tasks; each parent's children
  // are threaded to its card.
  const topLevel = useMemo(() => topLevelTasks(localTasks), [localTasks])
  const subtasksByParent = useMemo(() => groupSubtasksByParent(localTasks), [localTasks])

  // What can't be started yet is not in the way of what can. The calendar has every date.
  // By the server's day at first, or it would be there for a moment, and then gone.
  const [showLater, setShowLater] = useState(false)
  const day = today ?? serverDay
  const later = useMemo(() => (day ? topLevel.filter((t) => startsLater(t, day)) : []), [topLevel, day])
  const current = useMemo(
    () => (showLater || later.length === 0 ? topLevel : topLevel.filter((t) => !later.includes(t))),
    [topLevel, later, showLater],
  )

  // Calendar and matrix views group tasks by date / urgency themselves, so the
  // horizon filter (and the custom range) don't apply — they'd conflict with the
  // calendar's own month navigation and the matrix's quadrants.
  const isDateView = view === "calendar" || view === "matrix"

  // Horizon filtering is the only time-dependent part; before mount we force
  // horizon "all" so server markup and first client render agree (no hydration
  // mismatch), then re-filter once `now` is set. Date views always force it off.
  const visible = useMemo(() => {
    const effective: TaskFilters =
      now && !isDateView ? filters : { ...filters, horizon: "all", custom: undefined }
    return applyFilters(view === "calendar" ? topLevel : current, effective, now ?? new Date(0))
  }, [topLevel, current, filters, now, isDateView, view])

  // Manual drag-reorder is only meaningful (and collision-safe) when the board
  // shows the complete, manually-ordered set — not a filtered subset.
  const reorderable =
    filters.horizon === "all" &&
    filters.statuses.length === 0 &&
    filters.priorities.length === 0 &&
    filters.query.trim() === "" &&
    !filters.custom &&
    filters.listId === undefined &&
    filters.tags.length === 0 &&
    filters.sort === "manual"

  const setParam = useCallback(
    (patch: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString())
      for (const [k, v] of Object.entries(patch)) {
        if (v == null || v === "") params.delete(k)
        else params.set(k, v)
      }
      const qs = params.toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    },
    [router, pathname, searchParams]
  )

  const handleFilterChange = useCallback(
    (patch: Partial<TaskFilters>) => {
      const p: Record<string, string | null> = {}
      if ("statuses" in patch) p.status = patch.statuses!.length ? patch.statuses!.join(",") : null
      if ("priorities" in patch) p.priority = patch.priorities!.length ? patch.priorities!.join(",") : null
      if ("query" in patch) p.q = patch.query || null
      if ("tags" in patch) p.tags = patch.tags!.length ? patch.tags!.join(",") : null
      if ("sort" in patch) p.sort = patch.sort === "manual" ? null : patch.sort ?? null
      if ("horizon" in patch) {
        p.horizon = patch.horizon === "all" ? null : patch.horizon ?? null
        if (patch.horizon !== "custom") {
          p.from = null
          p.to = null
        }
      }
      if ("custom" in patch) {
        const from = toYMD(patch.custom?.from)
        const to = toYMD(patch.custom?.to)
        // Only stay on the custom horizon while at least one bound survives.
        // Setting it unconditionally meant clearing both date inputs left
        // horizon=custom with null bounds, which resolves to an empty range and
        // hides every undated task — with no smart list highlighted and both
        // inputs blank, so nothing on screen explained where the tasks went.
        // The state is URL-backed, so it could also be saved as a Saved View.
        p.horizon = from || to ? "custom" : null
        p.from = from
        p.to = to
      }
      setParam(p)
    },
    [setParam]
  )

  const handleSelectHorizon = useCallback(
    (horizon: DateHorizon) =>
      setParam({ horizon: horizon === "all" ? null : horizon, from: null, to: null }),
    [setParam]
  )

  const handleViewChange = useCallback(
    (v: ViewMode) => setParam({ view: v === "board" ? null : v }),
    [setParam]
  )

  const handleSelectList = useCallback(
    (listId: string | null) => {
      // Toggle off when re-selecting the active list.
      const value = filters.listId === listId ? undefined : listId
      setParam({ list: value === undefined ? null : value === null ? "inbox" : value })
    },
    [filters.listId, setParam]
  )

  const handleCreateList = useCallback(
    (name: string) => {
      settle(createList({ name }))
    },
    [settle]
  )

  /** What is said when the dialog is done with the list or tag that is being edited. */
  const see = useCallback(
    async <R extends { error?: string }>(asked: Promise<R>, gone?: () => void) => {
      const res = await answered(asked)
      if (!res.error) gone?.()
      if (!("unreachable" in res)) {
        router.refresh()
        dispatchTaskUpdate("task-updated", { by: "board" }) // an open task may have that tag
      }
      return res
    },
    [router]
  )

  // Save the current view under a name. Returns the action result so the sidebar
  // can surface a duplicate-name error inline.
  const handleSaveFilter = useCallback(
    async (name: string) => {
      const res = await answered(createSavedFilter({ name, query: currentQuery }))
      if ("success" in res) router.refresh()
      return res
    },
    [currentQuery, router]
  )

  const handleApplyFilter = useCallback(
    (query: string) => {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
    },
    [router, pathname]
  )

  const handleDeleteFilter = useCallback(
    (id: string) => {
      if (!window.confirm(t("Delete this saved view?"))) return
      settle(deleteSavedFilter(id))
    },
    [settle, t]
  )

  /** See the move of a card through that is already in the rows. */
  const settleMove = useCallback(
    async (id: string, status: string, change: Parameters<typeof settle>[0]) => {
      const completed = status === "completed"
      const rolls = completed && localTasks.some((t) => t.id === id && t.recurrence)
      if (rolls) rolling.add(id)
      // Completing may have rolled a recurring task forward, and only the server
      // knows to which date.
      await settle(change, { refresh: completed })
      if (rolls) rolling.delete(id) // no other move of it can say that it is through
      dispatchTaskUpdate("task-updated", { by: "board" }) // it may be open
    },
    [settle, localTasks]
  )

  const handleReorder = useCallback(
    (id: string, newStatus: string, newOrder: number) => {
      if (rolling.has(id)) return
      // Optimistic: update the task in place; views re-derive from localTasks.
      setLocalTasks((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                status: newStatus,
                order: newOrder,
                completedAt: isTerminalStatus(newStatus) ? t.completedAt ?? new Date() : null,
              }
            : t
        )
      )
      settleMove(id, newStatus, reorderTask({ id, newStatus, newOrder }))
    },
    [setLocalTasks, settleMove]
  )

  /**
   * The board asks for this when the gap between two neighbours is exhausted and
   * a midpoint would collide. It hands over the column's intended final order,
   * and the server respaces the whole column in one transaction.
   */
  const handleRenumber = useCallback(
    (status: string, orderedIds: string[], movedId: string) => {
      if (rolling.has(movedId)) return
      const positionById = new Map(orderedIds.map((id, i) => [id, i * 10]))
      setLocalTasks((prev) =>
        prev.map((t) =>
          positionById.has(t.id)
            ? {
                ...t,
                status,
                order: positionById.get(t.id)!,
                completedAt: isTerminalStatus(status) ? t.completedAt ?? new Date() : null,
              }
            : t
        )
      )
      settleMove(movedId, status, renumberTasks(status, orderedIds, movedId))
    },
    [setLocalTasks, settleMove]
  )

  const handleUpdate = useCallback(() => {
    setIsRefreshing(true)
    router.refresh()
    setTimeout(() => setIsRefreshing(false), 600)
  }, [router])

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center gap-4">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">{t("Tasks")}</h1>
          </div>
          {isRefreshing && (
            <div className="flex items-center gap-2 text-sm text-primary-600 animate-pulse">
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              {t("Updating...")}
            </div>
          )}
        </div>

        <button
          onClick={() => setShowCreate(true)}
          className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium"
        >
          {t("+ New Task")}
        </button>
      </div>

      <QuickAddBar onCreated={handleUpdate} lists={lists} listId={filters.listId} />

      <div className="flex flex-col beside:flex-row gap-3 beside:gap-6">
        <SmartListSidebar
          tasks={current}
          now={now}
          activeHorizon={filters.horizon}
          onSelectHorizon={handleSelectHorizon}
          lists={lists}
          activeListId={filters.listId}
          onSelectList={handleSelectList}
          onCreateList={handleCreateList}
          onEditList={(list) => setEditing({ what: "list", ...list })}
          savedFilters={savedFilters}
          activeSavedId={activeSavedId}
          onSaveFilter={handleSaveFilter}
          onApplyFilter={handleApplyFilter}
          onDeleteFilter={handleDeleteFilter}
        />

        <div className="flex-1 min-w-0">
          <FilterBar
            filters={filters}
            view={view}
            onChange={handleFilterChange}
            onViewChange={handleViewChange}
            allTags={allTags}
            onEditTag={(tag) => setEditing({ what: "tag", ...tag })}
          />

          {view === "board" ? (
            <TaskBoard
              tasks={visible}
              onReorder={handleReorder}
              onRenumber={handleRenumber}
              reorderable={reorderable}
              subtasksByParent={subtasksByParent}
            />
          ) : view === "list" ? (
            <TaskListView
              tasks={visible}
              now={now}
              subtasksByParent={subtasksByParent}
            />
          ) : view === "calendar" ? (
            <TaskCalendarView tasks={visible} now={now} />
          ) : (
            <TaskMatrixView
              tasks={visible}
              now={now}
              subtasksByParent={subtasksByParent}
            />
          )}

          {later.length > 0 && view !== "calendar" && (
            <button
              type="button"
              onClick={() => setShowLater(!showLater)}
              aria-pressed={showLater}
              className="mt-4 text-sm text-primary-700 hover:text-primary-900"
            >
              {t(showLater ? "Hide {n} that can't start yet" : "Show {n} that can't start yet", { n: later.length })}
            </button>
          )}
        </div>
      </div>

      {editing && (
        <NameDialog
          {...editing}
          onClose={() => setEditing(null)}
          onSave={(changed) => see((editing.what === "list" ? updateList : updateTag)(editing.id, changed))}
          onDelete={
            editing.what === "list"
              ? {
                  says: t("Delete this list? Its tasks move to the Inbox."),
                  run: () =>
                    see(deleteList(editing.id), () => filters.listId === editing.id && setParam({ list: null })),
                }
              : {
                  says: t("Delete this tag? It will be removed from all tasks."),
                  run: () =>
                    see(deleteTag(editing.id), () => {
                      const rest = filters.tags.filter((id) => id !== editing.id)
                      if (rest.length < filters.tags.length) setParam({ tags: rest.join(",") || null })
                    }),
                }
          }
        />
      )}

      {showCreate && (
        <Modal label={t("Create new task")} onClose={() => setShowCreate(false)} className="max-w-lg p-6">
          <h2 className="text-2xl font-bold text-gray-900 mb-4">{t("Create New Task")}</h2>
          <CreateTaskForm
            onClose={() => setShowCreate(false)}
            lists={lists}
            goals={goals}
            defaultListId={typeof filters.listId === "string" ? filters.listId : ""}
          />
        </Modal>
      )}
    </div>
  )
}
