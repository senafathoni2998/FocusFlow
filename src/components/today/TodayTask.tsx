"use client"

import FinishButton from "@/components/tasks/FinishButton"
import { formatMinutes } from "@/lib/duration"
import { localDayKey } from "@/lib/habitStats"
import { RECURRENCE_LABELS, type RecurrenceFreq } from "@/lib/recurrence"
import { subtaskProgress } from "@/lib/subtasks"
import { once } from "@/lib/once"
import { openTask } from "@/lib/openTask"
import { shortDay } from "@/lib/today"
import type { Task } from "@/types/task"
import MoveMenu from "./MoveMenu"

/** Of the button that finishes a task, to go on from one to the next. */
export const finishId = (taskId: string) => `finish-${taskId}`

interface TodayTaskProps {
  task: Task
  steps?: Task[]
  /** The name of the list it is on. */
  list?: string
  /** The day it is. */
  today: string
  onFinish: () => void
  onMove: (to: string | null) => void
}

/** One line of the Today page: finish it, move it, or open it from the title. */
export default function TodayTask({ task, steps, list, today, onFinish, onMove }: TodayTaskProps) {
  const { done, total } = subtaskProgress(steps)
  const day = localDayKey(new Date(task.dueDate!))
  const freq = task.recurrence?.freq as RecurrenceFreq | undefined

  return (
    <li className="flex items-start gap-1 pl-1 pr-2 py-1">
      <FinishButton id={finishId(task.id)} title={task.title} priority={task.priority} {...once(onFinish)} />

      <div className="flex-1 min-w-0 py-2">
        <button
          type="button"
          onClick={() => openTask(task.id)}
          className="max-w-full text-left font-medium text-gray-900 break-words hover:underline"
        >
          {task.title}
        </button>
        <p className="flex flex-wrap gap-x-3 text-sm text-gray-600">
          {day !== today && <span className="text-danger-700">{shortDay(day)}</span>}
          {task.status === "in-progress" && <span className="text-primary-700">In progress</span>}
          {task.priority !== "none" && (
            // The ring is enough for whoever sees its colour.
            <span className={task.priority === "high" ? undefined : "sr-only"}>
              {task.priority[0].toUpperCase() + task.priority.slice(1)} priority
            </span>
          )}
          {task.timeEstimateMin != null && <span>{formatMinutes(task.timeEstimateMin)}</span>}
          {total > 0 && (
            <span>
              {done}/{total} steps
            </span>
          )}
          {freq && <span>{RECURRENCE_LABELS[freq] ?? "Repeats"}</span>}
          {list && <span className="truncate">{list}</span>}
        </p>
      </div>

      <MoveMenu title={task.title} day={day} today={today} repeats={!!freq} onMove={onMove} />
    </li>
  )
}
