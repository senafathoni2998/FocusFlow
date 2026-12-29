"use client"

import { completeTask, deleteTask, restoreTask, undoCompleteTask, updateTask } from "@/app/actions/tasks"
import { answered } from "@/lib/answered"
import { localDayKey } from "@/lib/habitStats"
import { sayError, showNote } from "@/lib/note"
import { rolling } from "@/lib/rolling"
import { dispatchTaskUpdate } from "@/lib/taskEvents"
import { clientT } from "@/lib/i18n/client"
import type { Task } from "@/types/task"

/**
 * Finish or delete a task from wherever it is shown, say so with a way back, and have the
 * page look again. The Today page finishes its own: there it shows before the server has it.
 */

type Named = { id: string; title: string; status: string; recurrence?: unknown; dueDate?: Task["dueDate"] }
type Answer = { error?: string }

async function change<R extends Answer>(asked: Promise<R>) {
  const res = await answered(asked)
  if (res.error) sayError(res.error)
  if (!("unreachable" in res)) dispatchTaskUpdate("task-updated")
  return res
}

export async function finishTask(task: Named) {
  if (rolling.has(task.id)) return false // from another place on the page, just now
  if (task.recurrence) rolling.add(task.id)
  const res = await change(completeTask(task.id, task.dueDate ? localDayKey(new Date(task.dueDate)) : undefined))
  rolling.delete(task.id)
  if (!("success" in res)) return false
  const { before, next } = res
  if (before) {
    showNote({
      text: clientT()("Finished “{title}”. Next: {day}", { title: task.title, day: clientT().day(next!) }),
      undo: () => change<Answer>(undoCompleteTask(task.id, before)),
    })
  } else {
    showNote({
      text: clientT()("Finished “{title}”", { title: task.title }),
      undo: () => change<Answer>(updateTask(task.id, { status: task.status })),
    })
  }
  return true
}

export async function reopenTask(task: Pick<Named, "id">) {
  await change<Answer>(updateTask(task.id, { status: "todo" }))
}

export async function removeTask(task: Pick<Named, "id" | "title">) {
  const res = await change(deleteTask(task.id))
  if (!("success" in res)) return false
  showNote({ text: clientT()("Deleted “{title}”", { title: task.title }), undo: () => change<Answer>(restoreTask(res.trashId!)) })
  return true
}
