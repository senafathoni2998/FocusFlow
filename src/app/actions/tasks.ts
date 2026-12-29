"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { auth } from "@/lib/auth"
import { ApiError } from "@/lib/apiResponse"
import * as taskService from "@/lib/services/taskService"
import * as trashService from "@/lib/services/trashService"
import { getLists } from "@/app/actions/lists"
import { getGoalOptions } from "@/app/actions/goals"
import { datesForBrowser, dayForBrowser } from "@/lib/userClock"
import { z } from "zod"
import {
  TASK_STATUSES,
  TASK_PRIORITIES,
  isTerminalStatus,
  ORDER_STEP,
} from "@/lib/taskConstants"
import type { Repeat } from "@/lib/recurrence"
import { localDayKey } from "@/lib/habitStats"

/** Null clears an estimate. 0, or a half, is none that can be kept. */
const estimateOrNone = (v?: number | null) =>
  v === null || (Number.isInteger(v) && v! > 0) ? v : undefined

/** Where a repeating task went, by its name: the midnight that is kept here is another day elsewhere. */
const nextDay = (before?: taskService.BeforeRoll) => before && localDayKey(before.rolledTo.dueDate)

/** Every page that shows them. */
function tasksChanged() {
  for (const page of ["/today", "/upcoming", "/tasks", "/dashboard", "/goals"]) revalidatePath(page)
}

export async function createTask(data: {
  title: string
  description?: string
  priority?: string
  dueDate?: string
  startDate?: string
  isAllDay?: boolean
  timeEstimateMin?: number
  estimatedPomos?: number
  parentTaskId?: string
  listId?: string | null
  goalId?: string | null
  tags?: string[]
  reminders?: string[]
  recurrence?: Repeat | string | null
}) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  try {
    const task = await taskService.createTask(session.user.id, { ...data, priority: data.priority || undefined })
    tasksChanged()
    return { success: true, task }
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { error: "Invalid input", details: error.errors }
    }
    return { error: error instanceof ApiError ? error.message : "Failed to create task" }
  }
}

export async function updateTask(
  id: string,
  data: {
    title?: string
    description?: string
    status?: string
    priority?: string
    dueDate?: string
    startDate?: string
    isAllDay?: boolean
    timeEstimateMin?: number | null
    estimatedPomos?: number | null
    parentTaskId?: string | null
    listId?: string | null
    goalId?: string | null
    tags?: string[]
    reminders?: string[]
    recurrence?: Repeat | string | null
  }
) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  const { title, status, priority, timeEstimateMin, estimatedPomos, ...rest } = data
  if (status && !TASK_STATUSES.includes(status as never)) return { error: "Invalid status" }
  if (priority && !TASK_PRIORITIES.includes(priority as never)) return { error: "Invalid priority" }

  try {
    // A form or the assistant may send what says nothing. That stays as it was.
    const task = await taskService.updateTask(session.user.id, id, {
      ...rest,
      title: title || undefined,
      dueDate: rest.dueDate ?? undefined,
      startDate: rest.startDate ?? undefined,
      status: status || undefined,
      priority: priority || undefined,
      timeEstimateMin: estimateOrNone(timeEstimateMin),
      estimatedPomos: estimateOrNone(estimatedPomos),
    })
    tasksChanged()
    return { success: true, task }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to update task" }
  }
}

export async function deleteTask(id: string) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  try {
    const { trashId } = await taskService.deleteTask(session.user.id, id)
    tasksChanged()
    return { success: true, trashId }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to delete task" }
  }
}

/**
 * Mark a task complete. A recurring one that rolled forward instead comes with what
 * undoCompleteTask needs to take that back. `on` is the day it was shown on.
 */
export async function completeTask(id: string, on?: string) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    const { recurred, before, task } = await taskService.completeTask(session.user.id, id, on)
    tasksChanged()
    return { success: true, recurred, before, next: nextDay(before), task }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to complete task" }
  }
}

/** Take back deleteTask, with what it returned. */
export async function restoreTask(trashId: string) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    await trashService.restoreTask(session.user.id, trashId)
    tasksChanged()
    return { success: true }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to undo" }
  }
}

/** A task with its steps, or the task of a step. */
export async function getTaskDetails(id: string) {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return { error: "Unauthorized" }

  try {
    const [found] = await taskService.taskRows(userId, { id })
    if (!found) return { error: "This task is gone." }
    const taskId = found.parentTaskId ?? found.id
    const rows = await taskService.taskRows(userId, { OR: [{ id: taskId }, { parentTaskId: taskId }] })
    const [lists, goals] = await Promise.all([getLists(), getGoalOptions()])
    const steps = rows.filter((row) => row.id !== taskId)
    const { dueDate, startDate, recurrence, ...task } = rows.find((row) => row.id === taskId)!
    return {
      task: {
        ...task,
        ...datesForBrowser({ dueDate, startDate }),
        recurrence: recurrence && { ...recurrence, until: dayForBrowser(recurrence.until) },
      },
      steps,
      lists,
      goals,
    }
  } catch {
    return { error: "Couldn't load this task." }
  }
}

export async function undoCompleteTask(id: string, before: taskService.BeforeRoll) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    await taskService.undoCompleteTask(session.user.id, id, before)
    tasksChanged()
    return { success: true }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to undo" }
  }
}

/** Put tasks on another day, given as yyyy-mm-dd, or on none. */
export async function moveTasks(moves: { id: string; to: string | null }[]) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    await taskService.moveTasks(session.user.id, moves)
    tasksChanged()
    return { success: true }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to move" }
  }
}

export async function getTasks() {
  // Every export in this file is a "use server" action, i.e. a publicly callable
  // endpoint. The user is therefore ALWAYS derived from the session here — an
  // earlier signature took an optional `userId` and skipped `auth()` when it was
  // supplied, which let an unauthenticated caller read any user's tasks.
  const session = await auth()
  const targetUserId = session?.user?.id

  if (!targetUserId) {
    return []
  }

  try {
    return await taskService.taskRows(targetUserId)
  } catch (error) {
    return []
  }
}

/**
 * Rewrite a whole column's `order` values as `index * ORDER_STEP`.
 *
 * `order` is an Int, so the midpoint insert used by drag-and-drop halves the gap
 * each time: 10/20 -> 15 -> 13 -> 12 -> 11, and the next midpoint rounds to 11 —
 * the successor's own order. The card then renders on the wrong side of it (the
 * server breaks ties by createdAt) and that slot becomes permanently
 * un-insertable, because every further drop produces 11 again. Raising the step
 * only delays it.
 *
 * The client calls this instead of reorderTask once the neighbouring gap is too
 * small to split, handing over the intended final ORDER of the column. Every id
 * is ownership-checked and every position is written in one transaction, so a
 * partial renumber can't leave the board in a state worse than it started.
 *
 * `movedId` is the card that was dropped, and the only one whose status may
 * change. The rest of the list is this tab's idea of the column: a task reopened
 * on another device since the page loaded is still in it, and must not be
 * finished again by somebody moving its neighbour.
 */
export async function renumberTasks(status: string, orderedIds: string[], movedId: string) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  if (!TASK_STATUSES.includes(status as never)) {
    return { error: "Invalid status" }
  }
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    return { error: "Nothing to reorder" }
  }
  // A column that large is not a real drag; refuse rather than issue 500 writes.
  if (orderedIds.length > 500) {
    return { error: "Too many tasks to reorder at once" }
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    return { error: "Duplicate task in order" }
  }
  if (!orderedIds.includes(movedId)) {
    return { error: "Task not found" }
  }

  try {
    // Every id must belong to the caller. Counting the owned rows is enough:
    // combined with the duplicate check above, a full match proves the set is
    // exactly the caller's.
    const owned = await prisma.task.findMany({
      where: { id: { in: orderedIds }, userId: session.user.id },
      select: { id: true, status: true, completedAt: true },
    })
    if (owned.length !== orderedIds.length) {
      return { error: "Task not found" }
    }

    const positions = new Map(orderedIds.map((id, index) => [id, index * ORDER_STEP]))
    let statusChange: { status?: string; completedAt?: Date | null } = {}

    const moved = owned.find((t) => t.id === movedId)
    if (moved && moved.status !== status) {
      if (status === "completed") {
        // Finishing a task is more than a label: a recurring one has to roll
        // forward. completeTask owns that rule, so the card goes through it.
        const completed = await completeTask(movedId)
        if (completed.error) return { error: completed.error }
        // It is back in To Do with its next date, where a position in this
        // column means nothing.
        if (completed.recurred) positions.delete(movedId)
      } else {
        statusChange = {
          status,
          completedAt: isTerminalStatus(status) ? moved.completedAt ?? new Date() : null,
        }
      }
    }

    await prisma.$transaction(
      Array.from(positions, ([id, order]) =>
        prisma.task.update({
          where: { id },
          data: { order, ...(id === movedId ? statusChange : {}) },
        })
      )
    )

    tasksChanged()
    return { success: true, count: positions.size }
  } catch (error) {
    console.error("[renumberTasks] Error:", error)
    return { error: "Failed to reorder tasks" }
  }
}

export async function reorderTask(data: {
  id: string
  newStatus: string
  newOrder: number
}) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  if (!TASK_STATUSES.includes(data.newStatus as never)) {
    return { error: "Invalid status" }
  }
  if (!Number.isInteger(data.newOrder)) {
    return { error: "Invalid order" }
  }

  try {
    const { recurred, before, task } = await taskService.reorderTask(session.user.id, data)
    tasksChanged()
    return { success: true, recurred, before, next: nextDay(before), task }
  } catch (error) {
    if (error instanceof ApiError) return { error: error.message }
    console.error("[reorderTask] Error:", error)
    return { error: "Failed to reorder task" }
  }
}
