import { addDays, format } from "date-fns"
import type { Task } from "@/types/task"
import { localDayKey } from "@/lib/habitStats"
import { topLevelTasks } from "@/lib/subtasks"
import { isTerminalStatus } from "@/lib/taskConstants"
import { applySort } from "@/lib/taskFilters"

/**
 * What the Today page is made of. A day goes by its name here, such as "2026-12-28":
 * the server and the browser each make their own midnight of it, and so agree.
 */

const midnight = (day: string) => new Date(`${day}T00:00`)

export interface DayPlan {
  overdue: Task[]
  today: Task[]
  /** Finished on this day, the last one first. */
  done: Task[]
  /** The estimates of all that is still to be done. */
  minutes: number
}

export function planFor(day: string, tasks: Task[]): DayPlan {
  const start = midnight(day)
  const end = addDays(start, 1)
  const top = topLevelTasks(tasks)
  const open = applySort(
    applySort(top.filter((t) => t.dueDate && !isTerminalStatus(t.status)), "manual"),
    "priority",
  )
  const overdue = applySort(open.filter((t) => new Date(t.dueDate!) < start), "due")
  const today = open.filter((t) => new Date(t.dueDate!) >= start && new Date(t.dueDate!) < end)

  const at = (t: Task) => new Date(t.completedAt!)
  const done = top
    .filter((t) => t.status === "completed" && t.completedAt && at(t) >= start && at(t) < end)
    .sort((a, b) => at(b).getTime() - at(a).getTime())

  const minutes = [...overdue, ...today].reduce((sum, t) => sum + (t.timeEstimateMin ?? 0), 0)
  return { overdue, today, done, minutes }
}

/** Not to be thought of yet on `day`. */
export const startsLater = (task: Task, day: string) =>
  !!task.startDate &&
  !isTerminalStatus(task.status) &&
  localDayKey(new Date(task.startDate)) > day &&
  !(task.dueDate && localDayKey(new Date(task.dueDate)) <= day)

/** Where a task can be put with one tap. */
export function otherDays(day: string): { label: string; day: string }[] {
  const inDays = (n: number) => localDayKey(addDays(midnight(day), n))
  return [
    { label: "Today", day },
    { label: "Tomorrow", day: inDays(1) },
    { label: "Next week", day: inDays(7) },
  ]
}

/** "Mon, Dec 28" */
export const shortDay = (day: string) => format(midnight(day), "EEE, MMM d")

/** "Monday, December 28" */
export const longDay = (day: string) => format(midnight(day), "EEEE, MMMM d")
