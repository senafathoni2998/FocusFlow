"use client"

import { useDraggable } from "@dnd-kit/core"
import { CSS } from "@dnd-kit/utilities"
import NotBefore from "@/components/tasks/NotBefore"
import MoveMenu from "@/components/today/MoveMenu"
import { localDayKey } from "@/lib/habitStats"
import { openTask } from "@/lib/openTask"
import { timeLeft } from "@/lib/week"
import type { Task } from "@/types/task"
import { useT } from "@/lib/i18n/client"

const TITLE = "min-w-0 flex-1 text-left text-sm text-gray-900 [overflow-wrap:anywhere] hover:underline"

interface PlannedTaskProps {
  task: Task
  /** The day it is. */
  today: string
  /** Where it was before the week was arranged. */
  was?: string
  onMove: (to: string | null) => void
}

/** A task in the plan of a week. What takes longer is taller. */
export default function PlannedTask({ task, today, was, onMove }: PlannedTaskProps) {
  // Without its `attributes`, which would make a button of all of it: on a keyboard
  // the menu does the same.
  const t = useT()
  const { setNodeRef, listeners, transform, isDragging } = useDraggable({ id: task.id })
  const minutes = timeLeft(task)
  const day = task.dueDate ? localDayKey(new Date(task.dueDate)) : null

  return (
    <li
      ref={setNodeRef}
      {...listeners}
      style={{ minHeight: Math.min(160, (minutes ?? 0) * 0.6), transform: CSS.Translate.toString(transform) }}
      className={`bg-white border border-gray-200 rounded-lg pl-3 pr-1 py-1 lg:cursor-grab ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      <div className="flex items-start">
        <button type="button" onClick={() => openTask(task.id)} className={`${TITLE} py-2 font-medium`}>
          {task.title}
        </button>
        {/* A date that is being selected in there is not a task that is dragged. */}
        <div onMouseDown={(e) => e.stopPropagation()}>
          <MoveMenu title={task.title} day={day} today={today} repeats={!!task.recurrence} onMove={onMove} />
        </div>
      </div>
      <p className="flex flex-wrap gap-x-2 pr-2 pb-1 text-xs text-gray-600">
        {day && day < today && <span className="text-danger-700">{t.day(day)}</span>}
        <span>
          {minutes === null
            ? t("No time yet")
            : minutes < task.timeEstimateMin!
              ? t("{time} left", { time: t.minutes(minutes) })
              : t.minutes(minutes)}
        </span>
        {task.priority === "high" && <span>{t("High priority")}</span>}
        {task.recurrence && <span>{t.repeat(task.recurrence)}</span>}
        <NotBefore task={task} />
        {was && <span className="text-primary-700">{was}</span>}
      </p>
    </li>
  )
}

/** A repeating task on a day on which it will be due again. There is nothing to move yet. */
export function ComesAgain({ task }: { task: Task }) {
  const t = useT()
  const minutes = timeLeft(task)
  return (
    <li className="flex items-baseline gap-2 border border-dashed border-gray-300 rounded-lg px-3 py-2 text-xs text-gray-600">
      <button type="button" onClick={() => openTask(task.id)} className={TITLE}>
        {task.title}
      </button>
      <span className="shrink-0">{minutes ? t.minutes(minutes) : t("Repeats")}</span>
    </li>
  )
}
