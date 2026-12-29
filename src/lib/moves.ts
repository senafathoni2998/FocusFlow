import { moveTasks } from "@/app/actions/tasks"
import { localDayKey } from "@/lib/habitStats"
import type { Task } from "@/types/task"

/** A task, and the day it goes to. Null: to none. */
export interface Move {
  task: Task
  to: string | null
}

/** For `change` of useTaskChanges: the tasks as they are after `moves`, and the request for that. */
export const moving = (moves: Move[]) =>
  [
    Object.fromEntries(moves.map(({ task, to }) => [task.id, { ...task, dueDate: to && `${to}T00:00` }])),
    moveTasks(moves.map(({ task, to }) => ({ id: task.id, to }))),
  ] as const

/** The way back. */
export const undone = (moves: Move[]): Move[] =>
  moves.map(({ task }) => ({ task, to: task.dueDate ? localDayKey(new Date(task.dueDate)) : null }))
