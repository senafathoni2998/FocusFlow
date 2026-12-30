import { addDays, differenceInCalendarDays } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import type { Goal } from "@/types/goal"

/**
 * Pure goal progress: a 0-100 percent (manual or numeric), an achieved flag, and
 * a timezone-safe day countdown to the target date.
 *
 * Timezone note: `targetDate` is a calendar-day deadline stored at UTC midnight.
 * We key it by its UTC calendar day and compare against the LOCAL calendar day of
 * "now", both reduced to a whole day-count, so the countdown never drifts by a
 * day across timezones (the same approach habitStats uses for check-ins).
 */

export interface GoalProgress {
  percent: number // 0-100
  isAchieved: boolean
  daysRemaining: number | null // null when no target date
  isOverdue: boolean
  /** Null when there is no date to be in time for, or nothing to say yet. */
  pace: GoalPace | null
}

export interface GoalPace {
  /** The percent it would be at today, going evenly from the day it was set to its date. */
  expected: number
  /** What is missing for that, in its own measure: books, tasks or percent. 0 when on pace. */
  behind: number
  /** The day it is done when it goes on as it did so far, as yyyy-MM-dd. */
  doneBy: string | null
}

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

/** How much is done, and of how much, in the goal's own measure. */
function amounts(goal: Goal): [done: number, all: number] {
  if (goal.progressType === "tasks") return [goal.taskCompleted ?? 0, goal.taskTotal ?? 0]
  if (goal.progressType === "numeric") return [goal.currentValue ?? 0, goal.targetValue ?? 0]
  return [goal.manualProgress ?? 0, 100]
}

/** The most that a goal can count to: enough for a house in rupiah. */
export const MOST_COUNTED = 1_000_000_000_000

/** How far one is after a step. As on paper: 1.2 - 1 is 0.2, and not 0.19999999999999996. */
export const afterStep = (soFar: number, step: number): number =>
  Math.max(0, Math.min(MOST_COUNTED, Number((soFar + step).toFixed(6))))

export function goalPercent(goal: Goal): number {
  const [done, all] = amounts(goal)
  return all > 0 ? clampPct((done / all) * 100) : 0
}

/** Days after which there is a pace to go by. */
const EARLY = 3
const FAR = 3650

function goalPace(goal: Goal, daysLeft: number, now: Date): GoalPace | null {
  const [done, all] = amounts(goal)
  const gone = goal.createdAt ? differenceInCalendarDays(now, new Date(goal.createdAt)) : 0
  if (goal.status !== "active" || daysLeft < 0 || gone < 1 || all <= 0 || done >= all) return null

  const share = gone / (gone + daysLeft)
  // Whole ones: nobody is a third of a book behind. And not over a few percent of a guess.
  const missing = Math.floor(all * share - done + 1e-9)
  const enough = goal.progressType === "manual" ? 5 : 1
  const more = done > 0 ? Math.ceil(((all - done) / done) * gone) : Infinity
  return {
    expected: clampPct(share * 100),
    behind: missing >= enough ? missing : 0,
    doneBy: gone >= EARLY && more < FAR ? localDayKey(addDays(now, more)) : null,
  }
}

/** Whole days from `now`'s local day to `target`'s UTC calendar day (can be negative). */
function daysUntil(target: Date, now: Date): number {
  const t = Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate())
  const n = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((t - n) / 86_400_000)
}

export function computeGoalProgress(goal: Goal, now: Date = new Date()): GoalProgress {
  const percent = goalPercent(goal)
  const isAchieved = goal.status === "achieved" || percent >= 100

  let daysRemaining: number | null = null
  let isOverdue = false
  if (goal.targetDate) {
    daysRemaining = daysUntil(new Date(goal.targetDate), now)
    isOverdue = daysRemaining < 0 && !isAchieved
  }

  const pace = daysRemaining === null ? null : goalPace(goal, daysRemaining, now)
  return { percent, isAchieved, daysRemaining, isOverdue, pace }
}
