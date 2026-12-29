import type { TaskStatus, TaskPriority } from "@/lib/taskConstants"

export type { TaskStatus, TaskPriority }

/**
 * Canonical client-facing Task shape.
 *
 * `status`/`priority` are typed as `string` (not the unions) so this interface
 * stays assignable from Prisma's generated row type, which types those columns
 * as `string`. Use `TaskStatus`/`TaskPriority` from `@/lib/taskConstants` when
 * typing form state or narrowing.
 *
 * Fields beyond the original set are optional so existing callers/tasks that
 * predate the Phase 1 migration remain valid.
 */
export interface Task {
  id: string
  title: string
  description?: string | null
  status: string
  priority: string
  /** In a browser this is a string: see dayForBrowser in lib/userClock.ts. */
  dueDate?: Date | string | null
  order?: number | null
  // Phase 1 additions
  /** Not to be thought of before that day. In a browser a string, too. */
  startDate?: Date | string | null
  isAllDay?: boolean
  completedAt?: Date | string | null
  timeEstimateMin?: number | null
  estimatedPomos?: number | null
  /** Derived: summed wall-clock minutes of this task's completed pomodoros. */
  actualMin?: number
  priorityRank?: number
  parentTaskId?: string | null
  listId?: string | null
  goalId?: string | null
  tags?: TagSummary[]
  recurrence?: RecurrenceSummary | null
  reminders?: ReminderSummary[]
}

/** A task reminder's minimal shape (badge count, form list). */
export interface ReminderSummary {
  id: string
  triggerAt: Date | string
  /** When it was to ring before it was put off. */
  snoozedFrom?: Date | string | null
}

/** What the client UI needs of a rule: see RecurrenceRule in schema.prisma. */
export interface RecurrenceSummary {
  freq: string
  interval?: number
  byWeekday?: number[]
  anchorMode?: string
  until?: Date | string | null
  count?: number | null
  completedCount?: number
}

/** Minimal list shape the client UI needs (sidebar, form dropdowns). */
export interface ListSummary {
  id: string
  name: string
  color?: string | null
}

/** Minimal tag shape the client UI needs (chips, filter). */
export interface TagSummary {
  id: string
  name: string
  color?: string | null
}

/** A saved task view: a name + the canonical URL query it restores. */
export interface SavedFilterSummary {
  id: string
  name: string
  query: string
}

/** Presentation view modes for the task workspace (used from Phase 2 onward). */
export type ViewMode = "board" | "list" | "calendar" | "matrix"

/** How the current view groups tasks. */
export type GroupBy = "status" | "priority" | "timeSection" | "none"
