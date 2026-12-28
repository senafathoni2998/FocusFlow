"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { auth } from "@/lib/auth"
import { ApiError } from "@/lib/apiResponse"
import * as taskService from "@/lib/services/taskService"
import * as trashService from "@/lib/services/trashService"
import { getLists } from "@/app/actions/lists"
import { getGoalOptions } from "@/app/actions/goals"
import { dayForBrowser } from "@/lib/userClock"
import { z } from "zod"
import {
  TASK_STATUSES,
  TASK_PRIORITIES,
  priorityRankOf,
  isTerminalStatus,
  ORDER_STEP,
} from "@/lib/taskConstants"
import { isRecurrenceFreq } from "@/lib/recurrence"
import { localDayKey } from "@/lib/habitStats"

/**
 * Parse a date input into a Date anchored at LOCAL midnight.
 *
 * `<input type="date">` and the AI both send bare `YYYY-MM-DD` strings.
 * `new Date("YYYY-MM-DD")` parses as UTC midnight, which shifts the day
 * backwards in negative-offset timezones. Building from parts preserves the
 * calendar day the user picked. Full ISO strings (with a time) are parsed as-is.
 */
function parseDateInput(input?: string | null): Date | null {
  if (!input) return null
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input)
  if (bare) {
    const year = Number(bare[1])
    const month = Number(bare[2])
    const day = Number(bare[3])
    const d = new Date(year, month - 1, day)
    // Reject out-of-range values that JS would silently roll over
    // (e.g. "2024-13-45"); the components must round-trip exactly.
    if (
      d.getFullYear() !== year ||
      d.getMonth() !== month - 1 ||
      d.getDate() !== day
    ) {
      return null
    }
    return d
  }
  const d = new Date(input)
  return isNaN(d.getTime()) ? null : d
}

/**
 * Normalize an estimate field for an update: `null` clears it, a positive integer
 * sets it, and anything else (0, negative, non-integer) returns `undefined` so the
 * caller leaves the column untouched rather than persisting garbage.
 */
function normalizeEstimate(v: number | null): number | null | undefined {
  if (v === null) return null
  return Number.isInteger(v) && v > 0 ? v : undefined
}

/** Every page that shows them. */
function tasksChanged() {
  for (const page of ["/today", "/upcoming", "/tasks", "/dashboard", "/goals"]) revalidatePath(page)
}

const taskSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  priority: z.enum(["none", "low", "medium", "high"]),
  dueDate: z.string().optional(),
  startDate: z.string().optional(),
  isAllDay: z.boolean().optional(),
  timeEstimateMin: z.number().int().positive().optional(),
  estimatedPomos: z.number().int().positive().optional(),
  parentTaskId: z.string().optional(),
  listId: z.string().nullable().optional(),
  goalId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  reminders: z.array(z.string()).max(100).optional(),
  recurrence: z.enum(["daily", "weekly", "monthly", "yearly"]).nullable().optional(),
})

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
  recurrence?: string | null
}) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  try {
    const validated = taskSchema.parse({
      title: data.title,
      description: data.description,
      priority: data.priority || "medium",
      dueDate: data.dueDate,
      startDate: data.startDate,
      isAllDay: data.isAllDay,
      timeEstimateMin: data.timeEstimateMin,
      estimatedPomos: data.estimatedPomos,
      parentTaskId: data.parentTaskId,
      listId: data.listId,
      goalId: data.goalId,
      tags: data.tags,
      reminders: data.reminders,
      recurrence: data.recurrence,
    })

    // If creating a subtask, verify the parent belongs to this user.
    if (validated.parentTaskId) {
      const parent = await prisma.task.findFirst({
        where: { id: validated.parentTaskId, userId: session.user.id },
        select: { id: true },
      })
      if (!parent) {
        return { error: "Parent task not found" }
      }
    }

    // Verify list ownership if a list was chosen.
    if (validated.listId) {
      const list = await prisma.list.findFirst({
        where: { id: validated.listId, userId: session.user.id },
        select: { id: true },
      })
      if (!list) {
        return { error: "List not found" }
      }
    }

    // Verify goal ownership if a goal was chosen.
    if (validated.goalId) {
      const goal = await prisma.goal.findFirst({
        where: { id: validated.goalId, userId: session.user.id },
        select: { id: true },
      })
      if (!goal) {
        return { error: "Goal not found" }
      }
    }

    // Place new tasks at the end of the "todo" column with a spaced `order`, so
    // drag-reordering has integer room to insert between existing tasks (rather
    // than everything defaulting to 0).
    const maxOrder = await prisma.task.aggregate({
      where: { userId: session.user.id, status: "todo" },
      _max: { order: true },
    })
    const nextOrder = (maxOrder._max.order ?? 0) + 10
    const tagInput = taskService.tagCreateInput(validated.tags, session.user.id)
    const reminderInput = taskService.reminderCreateInput(validated.reminders, session.user.id)

    // Create the recurrence rule up front (if any) and link it by scalar id, so
    // the Task create stays in Prisma's "unchecked" (scalar FK) form.
    let recurrenceId: string | undefined
    if (isRecurrenceFreq(validated.recurrence)) {
      const rule = await prisma.recurrenceRule.create({
        data: {
          freq: validated.recurrence,
          interval: 1,
          anchorMode: "due",
          // The first occurrence's date, so monthly/yearly rolls don't drift.
          anchorDate:
            parseDateInput(validated.dueDate) ?? parseDateInput(validated.startDate) ?? undefined,
          userId: session.user.id,
        },
      })
      recurrenceId = rule.id
    }

    const task = await prisma.task.create({
      data: {
        title: validated.title,
        description: validated.description,
        priority: validated.priority,
        priorityRank: priorityRankOf(validated.priority),
        dueDate: parseDateInput(validated.dueDate),
        startDate: parseDateInput(validated.startDate),
        isAllDay: validated.isAllDay ?? true,
        timeEstimateMin: validated.timeEstimateMin,
        estimatedPomos: validated.estimatedPomos,
        parentTaskId: validated.parentTaskId,
        listId: validated.listId,
        goalId: validated.goalId,
        order: nextOrder,
        recurrenceId,
        ...(tagInput.length ? { tags: { create: tagInput } } : {}),
        ...(reminderInput.length ? { reminders: { create: reminderInput } } : {}),
        userId: session.user.id,
      },
    })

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
    recurrence?: string | null
  }
) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  try {
    // Verify task ownership (and load existing reminders so we can diff, not
    // replace, them below — a full replace would resurface already-delivered ones).
    const existingTask = await prisma.task.findFirst({
      where: { id, userId: session.user.id },
      include: {
        reminders: { select: { id: true, triggerAt: true } },
        recurrence: { select: { freq: true } },
      },
    })

    if (!existingTask) {
      return { error: "Task not found" }
    }

    const updateData: any = {}
    if (data.title) updateData.title = data.title
    if (data.description !== undefined) updateData.description = data.description

    if (data.status) {
      if (!TASK_STATUSES.includes(data.status as never)) {
        return { error: "Invalid status" }
      }
      updateData.status = data.status
      // Stamp completedAt on entering a terminal state (preserving an existing
      // completion time), clear it when reopening.
      if (isTerminalStatus(data.status)) {
        updateData.completedAt = existingTask.completedAt ?? new Date()
      } else {
        updateData.completedAt = null
      }
    }

    if (data.priority) {
      if (!TASK_PRIORITIES.includes(data.priority as never)) {
        return { error: "Invalid priority" }
      }
      updateData.priority = data.priority
      updateData.priorityRank = priorityRankOf(data.priority)
    }

    if (data.dueDate !== undefined) {
      // An empty string is an explicit "clear". A non-empty value that fails to
      // parse (e.g. an out-of-range or non-ISO date the AI rendered) must NOT
      // silently wipe the existing date — leave it untouched in that case.
      if (data.dueDate === "") {
        updateData.dueDate = null
      } else {
        const parsed = parseDateInput(data.dueDate)
        if (parsed) updateData.dueDate = parsed
      }
    }
    if (data.startDate !== undefined) {
      if (data.startDate === "") {
        updateData.startDate = null
      } else {
        const parsed = parseDateInput(data.startDate)
        if (parsed) updateData.startDate = parsed
      }
    }
    if (data.isAllDay !== undefined) updateData.isAllDay = data.isAllDay
    // Estimates: null clears; a positive integer sets; anything else (0, negative,
    // non-int) is ignored so a bad value can't reach the column (the create path
    // enforces the same via zod .int().positive()).
    if (data.timeEstimateMin !== undefined) {
      const v = normalizeEstimate(data.timeEstimateMin)
      if (v !== undefined) updateData.timeEstimateMin = v
    }
    if (data.estimatedPomos !== undefined) {
      const v = normalizeEstimate(data.estimatedPomos)
      if (v !== undefined) updateData.estimatedPomos = v
    }

    if (data.parentTaskId !== undefined) {
      if (data.parentTaskId === null) {
        updateData.parentTaskId = null
      } else if (data.parentTaskId === id) {
        return { error: "A task cannot be its own parent" }
      } else {
        const parent = await prisma.task.findFirst({
          where: { id: data.parentTaskId, userId: session.user.id },
          select: { id: true },
        })
        if (!parent) {
          return { error: "Parent task not found" }
        }
        updateData.parentTaskId = data.parentTaskId
      }
    }

    if (data.listId !== undefined) {
      if (data.listId === null) {
        updateData.listId = null
      } else {
        const list = await prisma.list.findFirst({
          where: { id: data.listId, userId: session.user.id },
          select: { id: true },
        })
        if (!list) {
          return { error: "List not found" }
        }
        updateData.listId = data.listId
      }
    }

    if (data.goalId !== undefined) {
      if (data.goalId === null) {
        updateData.goalId = null
      } else {
        const goal = await prisma.goal.findFirst({
          where: { id: data.goalId, userId: session.user.id },
          select: { id: true },
        })
        if (!goal) {
          return { error: "Goal not found" }
        }
        updateData.goalId = data.goalId
      }
    }

    if (data.tags !== undefined) {
      // Replace the full tag set: clear existing joins, then connect/create.
      updateData.tags = {
        deleteMany: {},
        create: taskService.tagCreateInput(data.tags, session.user.id),
      }
    }

    if (data.reminders !== undefined) {
      // Diff instead of replace: keep reminders whose instant is unchanged (so a
      // delivered reminder's dispatchedAt survives an unrelated task edit), delete
      // the ones that were removed, and create only the genuinely new instants.
      const incoming = taskService.reminderCreateInput(data.reminders, session.user.id)
      const incomingTimes = new Set(incoming.map((r) => r.triggerAt.getTime()))
      const existing = (existingTask.reminders ?? []) as { id: string; triggerAt: Date }[]
      const existingTimes = new Set(existing.map((r) => new Date(r.triggerAt).getTime()))

      const toDeleteIds = existing
        .filter((r) => !incomingTimes.has(new Date(r.triggerAt).getTime()))
        .map((r) => r.id)
      const toCreate = incoming.filter((r) => !existingTimes.has(r.triggerAt.getTime()))

      const reminderWrite: { deleteMany?: { id: { in: string[] } }; create?: typeof toCreate } = {}
      if (toDeleteIds.length) reminderWrite.deleteMany = { id: { in: toDeleteIds } }
      if (toCreate.length) reminderWrite.create = toCreate
      // Only touch the relation when something actually changed.
      if (toDeleteIds.length || toCreate.length) updateData.reminders = reminderWrite
    }

    // Recurrence handled via scalar recurrenceId + separate rule queries, so the
    // update stays in the unchecked (scalar FK) form alongside listId/tags.
    let ruleToDelete: string | null = null
    // Also when only the date was changed: the rule goes by it.
    const freq = data.recurrence === undefined ? existingTask.recurrence?.freq : data.recurrence
    if (isRecurrenceFreq(freq)) {
      // Anchor to the task's (possibly just-changed) due/start date so
      // monthly/yearly rolls don't drift.
      const { dueDate, startDate } = { ...existingTask, ...updateData }
      const anchorDate = dueDate ?? startDate ?? null
      if (existingTask.recurrenceId) {
        // Re-anchor AND restart the occurrence count when the schedule actually
        // changes — either the frequency or the anchoring due/start date. Keeping
        // the old completedCount after a re-anchor would make computeNextOccurrence
        // (which uses anchor + interval*(completedCount+1)) jump far into the
        // future. A no-op save (the edit form resends recurrence + dates
        // unchanged) must leave both the anchor and the count alone.
        const oldAnchor = existingTask.dueDate ?? existingTask.startDate
        if (existingTask.recurrence?.freq !== freq || anchorDate?.getTime() !== oldAnchor?.getTime()) {
          await prisma.recurrenceRule.update({
            where: { id: existingTask.recurrenceId },
            data: { freq, anchorDate, completedCount: 0 },
          })
        }
      } else {
        const rule = await prisma.recurrenceRule.create({
          data: { freq, interval: 1, anchorMode: "due", anchorDate, userId: session.user.id },
        })
        updateData.recurrenceId = rule.id
      }
    } else if (existingTask.recurrenceId && data.recurrence !== undefined) {
      updateData.recurrenceId = null
      ruleToDelete = existingTask.recurrenceId
    }

    const task = await prisma.task.update({
      where: { id },
      data: updateData,
    })

    if (ruleToDelete) {
      await prisma.recurrenceRule.delete({ where: { id: ruleToDelete } }).catch(() => {})
    }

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
 * undoCompleteTask needs to take that back.
 */
export async function completeTask(id: string) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    const { recurred, before, task } = await taskService.completeTask(session.user.id, id)
    tasksChanged()
    // `next` by its name: the midnight that is kept here is another day elsewhere.
    return { success: true, recurred, before, next: before && localDayKey(before.rolledTo.dueDate), task }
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
    const { dueDate, startDate, ...task } = rows.find((row) => row.id === taskId)!
    return { task: { ...task, dueDate: dayForBrowser(dueDate), startDate: dayForBrowser(startDate) }, steps, lists, goals }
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

  // Task.status is an unconstrained String column and this is a public action, so
  // an unvalidated newStatus would write an arbitrary value that no view groups or
  // renders. The mobile API's reorderTask already enforced this via zod.
  if (!TASK_STATUSES.includes(data.newStatus as never)) {
    return { error: "Invalid status" }
  }
  if (!Number.isInteger(data.newOrder)) {
    return { error: "Invalid order" }
  }

  try {
    // Verify task ownership
    const existingTask = await prisma.task.findFirst({
      where: { id: data.id, userId: session.user.id },
    })

    if (!existingTask) {
      return { error: "Task not found" }
    }

    // Dropping it in Completed finishes it, see renumberTasks. If that rolled it
    // forward, it is back in To Do, where this position means nothing.
    if (data.newStatus === "completed" && existingTask.status !== "completed") {
      const completed = await completeTask(data.id)
      if (completed.error || completed.recurred) return completed
    }

    // Update the task with new status and order. Keep completedAt in sync when
    // a drag moves a card into (or out of) a terminal column.
    const task = await prisma.task.update({
      where: { id: data.id },
      data: {
        status: data.newStatus,
        order: data.newOrder,
        completedAt: isTerminalStatus(data.newStatus)
          ? existingTask.completedAt ?? new Date()
          : null,
      },
    })

    tasksChanged()

    return { success: true, task }
  } catch (error) {
    console.error("[reorderTask] Error:", error)
    return { error: "Failed to reorder task" }
  }
}
