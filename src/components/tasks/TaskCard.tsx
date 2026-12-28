"use client"

import { useState } from "react"
import Markdown from "@/components/ui/Markdown"
import { localDayKey } from "@/lib/habitStats"
import { once } from "@/lib/once"
import { openTask } from "@/lib/openTask"
import { subtaskProgress } from "@/lib/subtasks"
import { PRIORITY_SAID } from "@/lib/taskConstants"
import { finishTask, reopenTask } from "@/lib/taskActions"
import NotBefore from "./NotBefore"
import type { Task } from "@/types/task"
import FinishButton from "./FinishButton"
import { useT } from "@/lib/i18n/client"

/** A task on the Tasks page. Its title opens it; finishing it can be taken back. */
export default function TaskCard({ task, subtasks }: { task: Task; subtasks?: Task[] }) {
  const t = useT()
  /** Until the server has answered. */
  const [pressed, setPressed] = useState(false)
  const { done, total } = subtaskProgress(subtasks)
  const completed = task.status === "completed"
  const actual = task.actualMin ?? 0
  const estimate = task.timeEstimateMin

  const press = async () => {
    setPressed(true)
    await (completed ? reopenTask(task) : finishTask(task))
    setPressed(false)
  }

  return (
    <div
      className={`bg-white rounded-lg border border-gray-200 pl-1 pr-3 py-1.5 flex items-start gap-1 hover:shadow-sm transition ${completed ? "opacity-60" : ""}`}
    >
      <FinishButton
        title={task.title}
        priority={task.priority}
        done={completed !== pressed}
        disabled={pressed}
        {...once(press)}
      />

      <div className="flex-1 min-w-0 py-1.5">
        <h3>
          <button
            type="button"
            onClick={() => openTask(task.id)}
            className={`max-w-full text-left break-words font-medium hover:underline ${completed ? "line-through text-gray-600" : "text-gray-900"}`}
          >
            {task.title}
          </button>
        </h3>

        {task.description && (
          <div className="mt-0.5 max-h-16 overflow-hidden text-sm text-gray-600">
            <Markdown text={task.description} />
          </div>
        )}

        <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-gray-600">
          {task.dueDate && <span>{t.day(localDayKey(new Date(task.dueDate)))}</span>}
          <NotBefore task={task} />
          {task.priority !== "none" && (
            <span className={task.priority === "high" ? undefined : "sr-only"}>
              {t(PRIORITY_SAID[task.priority])}
            </span>
          )}
          {(estimate != null || actual > 0) && (
            <span className={estimate != null && actual > estimate ? "text-warning-700" : undefined}>
              {actual === 0
                ? t.minutes(estimate!)
                : estimate != null
                  ? t("{spent} spent of {estimate}", { spent: t.minutes(actual), estimate: t.minutes(estimate) })
                  : t("{spent} spent", { spent: t.minutes(actual) })}
            </span>
          )}
          {total > 0 && (
            <span>{t("{done}/{total} steps", { done, total })}</span>
          )}
          {task.recurrence && <span>{t.repeat(task.recurrence)}</span>}
          {(task.reminders?.length ?? 0) > 0 && (
            <span>{t.count(task.reminders!.length, "1 reminder", "{n} reminders")}</span>
          )}
          {task.tags?.map((tag) => (
            <span key={tag.id} className="text-primary-700">
              #{tag.name}
            </span>
          ))}
        </p>
      </div>
    </div>
  )
}
