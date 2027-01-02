import { z } from "zod"
import { addDays, differenceInCalendarDays, startOfDay } from "date-fns"
import type { Prisma, RecurrenceRule } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { ApiError, badRequest, notFound } from "@/lib/apiResponse"
import {
  TASK_STATUSES,
  TASK_PRIORITIES,
  priorityRankOf,
  isTerminalStatus,
} from "@/lib/taskConstants"
import { computeNextOccurrence, dayDone, laterOccurrences, shiftedReminders } from "@/lib/recurrence"
import { minutesOf } from "@/lib/sessionTiming"
import { normalizeTagName } from "@/lib/tags"
import { parseDateInput, startBy } from "@/lib/dateInput"
import { localDayKey } from "@/lib/habitStats"
import { NEW_TASK, recurrenceSchema, writeRule } from "@/lib/services/recurrenceService"
import { focusToday } from "@/lib/services/sessionService"
import { moveToTrash, trashIdOf } from "@/lib/services/trashService"
import { shortDay } from "@/lib/today"
import { recordTombstone } from "@/lib/tombstones"
import { userClock, type UserClock } from "@/lib/userClock"

/**
 * What the web (`src/app/actions/tasks.ts`) and the phone (`/api/v1`) do with tasks.
 * Both ask who it is first, and hand over the `userId`. What can't be done is thrown
 * as an `ApiError`. The rules are here and nowhere else: when each had its own copy,
 * whatever was fixed for one was still wrong for the other.
 */

// ---- Write helpers ------------------------------------------------------------

const MAX_TAG_LEN = 50
const MAX_TAGS_PER_TASK = 50

/**
 * Build the nested TaskTag create input from a list of tag names (deduped,
 * trimmed). Each tag is connected if the user has it already, otherwise created.
 * What goes over a limit is refused: a tag that was left out would only be missed
 * later.
 */
export function tagCreateInput(tagNames: string[] | undefined, userId: string) {
  // normalizeTagName also strips commas: the web forms and the ?tags= filter are
  // comma-delimited, so a name containing one gets split into two tags on the next
  // save and detaches from the task.
  const names = Array.from(new Set((tagNames ?? []).map((t) => normalizeTagName(t)).filter(Boolean)))
  if (names.some((name) => name.length > MAX_TAG_LEN)) {
    throw badRequest(`A tag can have at most ${MAX_TAG_LEN} characters.`)
  }
  if (names.length > MAX_TAGS_PER_TASK) {
    throw badRequest(`A task can have at most ${MAX_TAGS_PER_TASK} tags.`)
  }
  return names.map((name) => ({
    tag: {
      connectOrCreate: {
        where: { userId_name: { userId, name } },
        create: { name, userId },
      },
    },
  }))
}

/**
 * Make those of the tags that the user does not have yet, before a task is saved with them.
 * connectOrCreate looks first and creates after that: of two devices with the same new tag
 * both found nothing, and one of them failed. Here the database skips what is there. One
 * at a time, or two devices could each hold a tag that the other one waits for.
 */
async function makeTags(tags: ReturnType<typeof tagCreateInput> = []) {
  for (const { tag } of tags) {
    await prisma.tag.createMany({ data: tag.connectOrCreate.create, skipDuplicates: true })
  }
}

const MAX_REMINDERS_PER_TASK = 20

/**
 * Build nested Reminder create input from a list of ISO instants. Callers must
 * include the zone ("…Z"): a bare "YYYY-MM-DDTHH:mm" would be read in THIS
 * process's zone, which is not the user's: see withDraft in TaskReminderFields.
 * Invalid values are dropped and the set is deduped. Too many are refused, because
 * leaving some out would only show when they did not ring.
 */
export function reminderCreateInput(reminders: string[] | undefined, userId: string) {
  const seen = new Set<number>()
  const out: { triggerAt: Date; userId: string; dispatchedAt?: Date }[] = []
  for (const s of reminders ?? []) {
    const d = new Date(s)
    const t = d.getTime()
    if (isNaN(t) || seen.has(t)) continue
    if (out.length === MAX_REMINDERS_PER_TASK) {
      throw badRequest(`A task can have at most ${MAX_REMINDERS_PER_TASK} reminders.`)
    }
    seen.add(t)
    // One that is long over has nothing to ring for. A phone may only just have been able
    // to say so of one that is not.
    out.push({ triggerAt: d, userId, ...(Date.now() - t > 60 * 60_000 && { dispatchedAt: new Date() }) })
  }
  return out
}

function normalizeEstimate(v: number | null): number | null | undefined {
  if (v === null) return null
  return Number.isInteger(v) && v > 0 ? v : undefined
}

// ---- Schemas ------------------------------------------------------------------

const createSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  priority: z.enum(["none", "low", "medium", "high"]).optional(),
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
  recurrence: recurrenceSchema,
})

const updateSchema = z.object({
  /**
   * The `updatedAt` the caller last saw. Optional: omit it and the write is
   * last-wins, exactly as before.
   *
   * It exists for QUEUED edits. Online, the gap between reading a task and
   * saving it is about a second and last-wins is invisible. A PATCH queued on a
   * plane can sit for up to 14 days, and then silently overwrites whatever was
   * done from the web in between — with no trace anywhere. Sending the version
   * the edit was based on turns that into a 409 the client can show.
   */
  expectedUpdatedAt: z.string().datetime().optional(),
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  status: z.enum(["todo", "in-progress", "completed", "wont-do"]).optional(),
  priority: z.enum(["none", "low", "medium", "high"]).optional(),
  dueDate: z.string().optional(),
  startDate: z.string().optional(),
  isAllDay: z.boolean().optional(),
  timeEstimateMin: z.number().int().positive().nullable().optional(),
  estimatedPomos: z.number().int().positive().nullable().optional(),
  parentTaskId: z.string().nullable().optional(),
  listId: z.string().nullable().optional(),
  goalId: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  reminders: z.array(z.string()).max(100).optional(),
  recurrence: recurrenceSchema,
})

const reorderSchema = z.object({
  id: z.string().min(1),
  newStatus: z.enum(["todo", "in-progress", "completed", "wont-do"]),
  newOrder: z.number().int(),
})

/** What goes along with a task, wherever a client gets one. */
export const TASK_INCLUDE = {
  tags: { include: { tag: true } },
  recurrence: true,
  reminders: {
    select: { id: true, triggerAt: true, snoozedFrom: true },
    orderBy: { triggerAt: "asc" as const },
  },
}

type RawTask = {
  id: string
  tags?: { tag: unknown }[]
  [k: string]: unknown
}

/**
 * All-day due/start dates are stored at the SERVER's local midnight. Emit them to
 * mobile clients as a bare `yyyy-MM-dd` (the server-local calendar day) instead of
 * a UTC instant, so a device in a different timezone doesn't shift the day when it
 * parses the value (it parses a date-only string as its own local midnight). This
 * round-trips exactly with the `yyyy-MM-dd` the client sends on write.
 */
function toYmdLocal(d: unknown): string | null {
  if (!d) return null
  const dt = new Date(d as string | Date)
  return isNaN(dt.getTime()) ? null : localDayKey(dt)
}

/** The days of a rule are days, too: a phone in New York would put them on the one before. */
const ruleForPhone = (rule: RecurrenceRule | null | undefined) =>
  rule && { ...rule, until: toYmdLocal(rule.until), anchorDate: toYmdLocal(rule.anchorDate) }

/** Flatten TaskTag[] -> tag rows, expose all-day dates as calendar days, attach actualMin. */
function serializeTask(task: RawTask, actualMin = 0) {
  return {
    ...task,
    dueDate: toYmdLocal(task.dueDate),
    startDate: toYmdLocal(task.startDate),
    recurrence: ruleForPhone(task.recurrence as RecurrenceRule | null),
    tags: (task.tags ?? []).map((tt) => tt.tag),
    actualMin,
  }
}

async function actualMinFor(userId: string, taskId: string): Promise<number> {
  const sessions = await prisma.focusSession.findMany({
    where: { userId, status: "completed", type: "pomodoro", taskId },
    select: { startTime: true, endTime: true },
  })
  return sessions.reduce((sum, s) => sum + minutesOf(s), 0)
}

// ---- Operations ---------------------------------------------------------------

/**
 * The wire shape of a task, for EVERY endpoint that returns one.
 *
 * Exported so delta sync uses this and not a raw Prisma row. It did the latter,
 * and the difference was not cosmetic: `actualMin` came back absent (rendering
 * as 0 in the estimate-vs-actual pill) and the all-day dates came back as full
 * instants instead of `yyyy-MM-dd`, which is precisely the timezone shift
 * toYmdLocal exists to prevent. A client merging sync into what it got from
 * GET /tasks — the entire premise of delta sync — silently degraded both.
 *
 * One `actualMin` query for the whole batch, not one per task.
 */
export async function serializeTasksFor(userId: string, tasks: unknown[]) {
  const actualByTask = await actualMinByTask(userId)
  return tasks.map((t) =>
    serializeTask(t as RawTask, actualByTask.get((t as RawTask).id) ?? 0),
  )
}

async function actualMinByTask(userId: string): Promise<Map<string, number>> {
  const sessions = await prisma.focusSession.findMany({
    where: { userId, status: "completed", type: "pomodoro", taskId: { not: null } },
    select: { taskId: true, startTime: true, endTime: true },
  })
  const actualByTask = new Map<string, number>()
  for (const s of sessions) {
    if (s.taskId) actualByTask.set(s.taskId, (actualByTask.get(s.taskId) ?? 0) + minutesOf(s))
  }
  return actualByTask
}

export async function listTasks(userId: string) {
  const tasks = await prisma.task.findMany({
    where: { userId },
    orderBy: [{ order: "asc" }, { createdAt: "desc" }],
    include: TASK_INCLUDE,
  })
  return serializeTasksFor(userId, tasks)
}

/** Tasks as the web pages take them: with their tags, the time spent on them, and dates that are dates. */
export async function taskRows(userId: string, where: Prisma.TaskWhereInput = {}) {
  const tasks = await prisma.task.findMany({
    where: { ...where, userId },
    orderBy: [{ order: "asc" }, { createdAt: "desc" }],
    include: TASK_INCLUDE,
  })
  const spent = await actualMinByTask(userId)
  return tasks.map((t) => ({
    ...t,
    tags: (t.tags ?? []).map((tt) => tt.tag),
    actualMin: spent.get(t.id) ?? 0,
  }))
}

/**
 * What the Today page is about, and not years of finished tasks: what is due by now,
 * what was finished today, and the steps of either. Tomorrow's come along for a page
 * that was left open and wakes up without a connection.
 */
export async function tasksForToday(userId: string, clock: UserClock) {
  const today = startOfDay(clock.now)
  const wanted: Prisma.TaskWhereInput = {
    OR: [
      { status: { in: ["todo", "in-progress"] }, dueDate: { lt: addDays(today, 2) } },
      { status: "completed", completedAt: { gte: clock.momentOf(today) } },
    ],
  }
  return taskRows(userId, { OR: [{ parentTaskId: null, ...wanted }, { parentTask: wanted }] })
}

/** How far ahead a week can be planned, in days. */
export const PLANNING_DAYS = 28

/** Whatever is still to be done, and when it comes round again. */
export async function tasksToPlan(userId: string, clock: UserClock) {
  const tasks = await taskRows(userId, { parentTaskId: null, status: { in: ["todo", "in-progress"] } })
  const today = startOfDay(clock.now)
  const until = addDays(today, PLANNING_DAYS)
  return tasks.map((task) => ({
    ...task,
    later:
      task.recurrence && task.dueDate
        ? laterOccurrences(task.recurrence, task.dueDate, until, dayDone(clock.now), today).map(localDayKey)
        : undefined,
  }))
}

/** Minutes that went into tasks today: focus, or the estimate of what was finished without it. */
export async function doneToday(userId: string, clock: UserClock): Promise<number> {
  const [focus, finished] = await Promise.all([
    focusToday(userId, clock),
    prisma.task.findMany({
      where: {
        userId,
        status: "completed",
        completedAt: { gte: clock.momentOf(startOfDay(clock.now)) },
        timeEstimateMin: { not: null },
        sessions: { none: { status: "completed" } },
      },
      select: { timeEstimateMin: true },
    }),
  ])
  return finished.reduce((sum, t) => sum + t.timeEstimateMin!, focus)
}

export async function tasksByIds(userId: string, ids: string[]) {
  const tasks = await prisma.task.findMany({ where: { userId, id: { in: ids } }, include: TASK_INCLUDE })
  return serializeTasksFor(userId, tasks)
}

export async function getTaskById(userId: string, id: string) {
  const task = await prisma.task.findFirst({
    where: { id, userId },
    include: TASK_INCLUDE,
  })
  if (!task) throw notFound("Task not found")
  return serializeTask(task as RawTask, await actualMinFor(userId, id))
}

export async function createTask(userId: string, input: unknown) {
  const v = createSchema.parse(input)
  const priority = v.priority ?? "medium"

  if (v.parentTaskId) {
    const parent = await prisma.task.findFirst({
      where: { id: v.parentTaskId, userId },
      select: { id: true },
    })
    if (!parent) throw notFound("Parent task not found")
  }
  if (v.listId) {
    const list = await prisma.list.findFirst({ where: { id: v.listId, userId }, select: { id: true } })
    if (!list) throw notFound("List not found")
  }
  if (v.goalId) {
    const goal = await prisma.goal.findFirst({ where: { id: v.goalId, userId }, select: { id: true } })
    if (!goal) throw notFound("Goal not found")
  }

  const maxOrder = await prisma.task.aggregate({
    where: { userId, status: "todo" },
    _max: { order: true },
  })
  const nextOrder = (maxOrder._max.order ?? 0) + 10
  const tagInput = tagCreateInput(v.tags, userId)
  const reminderInput = reminderCreateInput(v.reminders, userId)

  const dueDate = parseDateInput(v.dueDate)
  const startDate = startBy(parseDateInput(v.startDate), dueDate)
  const recurrenceId = await writeRule(userId, NEW_TASK, v.recurrence, dueDate ?? startDate)
  await makeTags(tagInput)

  const task = await prisma.task.create({
    data: {
      title: v.title,
      description: v.description,
      priority,
      priorityRank: priorityRankOf(priority),
      dueDate,
      startDate,
      isAllDay: v.isAllDay ?? true,
      timeEstimateMin: v.timeEstimateMin,
      estimatedPomos: v.estimatedPomos,
      parentTaskId: v.parentTaskId,
      listId: v.listId,
      goalId: v.goalId,
      order: nextOrder,
      recurrenceId,
      ...(tagInput.length ? { tags: { create: tagInput } } : {}),
      ...(reminderInput.length ? { reminders: { create: reminderInput } } : {}),
      userId,
    },
    include: TASK_INCLUDE,
  })

  return serializeTask(task as RawTask, 0)
}

/**
 * What a new date says about how often a task was put off. Not when it is only planned
 * for another day to come, and taking it back takes that back as well.
 */
export function putOff(
  task: { dueDate: Date | null; recurrenceId: string | null; postponed: number },
  to: Date | null | undefined,
  today: Date,
) {
  const from = task.dueDate
  if (task.recurrenceId || !from || !to || (from > today && to > today)) return {}
  if (to > from) return { postponed: { increment: 1 } }
  return to < from && task.postponed > 0 ? { postponed: { decrement: 1 } } : {}
}

export const FOR_SHIFTING = { id: true, triggerAt: true, snoozedFrom: true } as const

/** What takes the reminders of a task along to another day. */
export function reminderShifts(
  reminders: { id: string; triggerAt: Date; snoozedFrom: Date | null }[],
  from: Date | null,
  to: Date | null,
) {
  const now = new Date()
  return (to ? shiftedReminders(reminders, from, to) : []).map((r) => ({
    where: { id: r.id },
    // Not for a time that is over, or it would ring at once.
    data: { triggerAt: r.triggerAt, snoozedFrom: null, dispatchedAt: r.triggerAt <= now ? now : null },
  }))
}

interface HeldReminder {
  id: string
  triggerAt: Date
  snoozedFrom: Date | null
}

/**
 * What to write so that a task has the reminders `wanted` (instants; undefined: those that
 * it has) on its new day. They are compared and not replaced: a new row would ring again
 * for a time that is over, and would not know that it was put off.
 */
export function reminderChanges(
  held: HeldReminder[],
  wanted: string[] | undefined,
  from: Date | null,
  to: Date | null,
  userId: string,
) {
  const shifts = reminderShifts(held, from, to)
  if (wanted === undefined) return shifts.length ? { update: shifts } : undefined

  const incoming = new Map(reminderCreateInput(wanted, userId).map((r) => [r.triggerAt.getTime(), r]))
  const update = shifts.filter(({ where, data }) => {
    const own = held.find((r) => r.id === where.id)!
    // Where it goes by its first time, or by the one that it was put off to.
    const places = [data.triggerAt.getTime(), own.triggerAt.getTime() + (to!.getTime() - from!.getTime())]
    const at = places.find((time) => incoming.has(time))
    return at !== undefined && incoming.delete(at)
  })
  const moved = new Set(update.map((u) => u.where.id))
  const gone = held.filter((r) => !moved.has(r.id) && !incoming.delete(r.triggerAt.getTime())).map((r) => r.id)
  const create = [...incoming.values()]
  if (!update.length && !gone.length && !create.length) return undefined
  return {
    ...(update.length && { update }),
    ...(gone.length && { deleteMany: { id: { in: gone } } }),
    ...(create.length && { create }),
  }
}

/** Whether a task is a step of `other`, or a step of a step of it, and so on. */
async function isUnder(userId: string, id: string, other: string): Promise<boolean> {
  const seen = new Set<string>()
  for (let at: string | null | undefined = id; at && !seen.has(at); ) {
    if (at === other) return true
    seen.add(at)
    at = (await prisma.task.findFirst({ where: { id: at, userId }, select: { parentTaskId: true } }))?.parentTaskId
  }
  return false
}

export async function updateTask(userId: string, id: string, input: unknown) {
  const data = updateSchema.parse(input)

  const existingTask = await prisma.task.findFirst({
    where: { id, userId },
    include: {
      reminders: { select: FOR_SHIFTING },
      recurrence: true,
    },
  })
  if (!existingTask) throw notFound("Task not found")

  // Deliberately NO Retry-After: this conflict is permanent, and the mobile
  // queue reads a 409 without that header as terminal — so it goes straight to
  // "Unsent changes" with the server's message, instead of burning six retries
  // on something no retry can fix.
  if (data.expectedUpdatedAt) {
    const expected = new Date(data.expectedUpdatedAt)
    if (
      !isNaN(expected.getTime()) &&
      existingTask.updatedAt.getTime() > expected.getTime()
    ) {
      throw new ApiError(409, "This task was changed somewhere else after you edited it")
    }
  }

  const updateData: Record<string, unknown> = {}
  if (data.title !== undefined) updateData.title = data.title
  if (data.description !== undefined) updateData.description = data.description

  if (data.status !== undefined) {
    if (!TASK_STATUSES.includes(data.status as never)) throw badRequest("Invalid status")
    updateData.status = data.status
    updateData.completedAt = isTerminalStatus(data.status)
      ? existingTask.completedAt ?? new Date()
      : null
  }

  if (data.priority !== undefined) {
    if (!TASK_PRIORITIES.includes(data.priority as never)) throw badRequest("Invalid priority")
    updateData.priority = data.priority
    updateData.priorityRank = priorityRankOf(data.priority)
  }

  if (data.dueDate !== undefined) {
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
  if (data.timeEstimateMin !== undefined) {
    const val = normalizeEstimate(data.timeEstimateMin)
    if (val !== undefined) updateData.timeEstimateMin = val
  }
  if (data.estimatedPomos !== undefined) {
    const val = normalizeEstimate(data.estimatedPomos)
    if (val !== undefined) updateData.estimatedPomos = val
  }

  if (data.parentTaskId !== undefined) {
    if (data.parentTaskId === null) {
      updateData.parentTaskId = null
    } else if (data.parentTaskId === id) {
      throw badRequest("A task cannot be its own parent")
    } else if (await isUnder(userId, data.parentTaskId, id)) {
      throw badRequest("A task cannot go under one of its own steps")
    } else {
      const parent = await prisma.task.findFirst({
        where: { id: data.parentTaskId, userId },
        select: { id: true },
      })
      if (!parent) throw notFound("Parent task not found")
      updateData.parentTaskId = data.parentTaskId
    }
  }

  if (data.listId !== undefined) {
    if (data.listId === null) {
      updateData.listId = null
    } else {
      const list = await prisma.list.findFirst({ where: { id: data.listId, userId }, select: { id: true } })
      if (!list) throw notFound("List not found")
      updateData.listId = data.listId
    }
  }

  if (data.goalId !== undefined) {
    if (data.goalId === null) {
      updateData.goalId = null
    } else {
      const goal = await prisma.goal.findFirst({ where: { id: data.goalId, userId }, select: { id: true } })
      if (!goal) throw notFound("Goal not found")
      updateData.goalId = data.goalId
    }
  }

  const tagInput = data.tags && tagCreateInput(data.tags, userId)
  if (tagInput) updateData.tags = { deleteMany: {}, create: tagInput }

  // After all else, because the series goes by the date that the task has now.
  const { dueDate, startDate } = { ...existingTask, ...updateData }
  if (startDate !== startBy(startDate, dueDate)) updateData.startDate = dueDate
  Object.assign(updateData, putOff(existingTask, dueDate, startOfDay((await userClock()).now)))
  const reminders = reminderChanges(existingTask.reminders ?? [], data.reminders, existingTask.dueDate, dueDate, userId)
  if (reminders) updateData.reminders = reminders
  const recurrenceId = await writeRule(userId, existingTask, data.recurrence, dueDate ?? startDate)
  if (recurrenceId !== undefined) updateData.recurrenceId = recurrenceId
  // These are rows of their own, and the task would not count as changed. By that a phone
  // hears of it, and an edit made somewhere else finds out that somebody was first.
  if (reminders || data.tags !== undefined || data.recurrence !== undefined) updateData.updatedAt = new Date()
  await makeTags(tagInput)

  const task = await prisma.task.update({
    where: { id },
    data: updateData,
    include: TASK_INCLUDE,
  })

  if (recurrenceId === null) {
    await prisma.recurrenceRule.delete({ where: { id: existingTask.recurrenceId! } }).catch(() => {})
  }

  return serializeTask(task as RawTask, await actualMinFor(userId, id))
}

/** A repeating task as it was before it rolled on, for undoCompleteTask. */
const beforeRollSchema = z.object({
  dueDate: z.coerce.date().nullable(),
  startDate: z.coerce.date().nullable(),
  status: z.enum(TASK_STATUSES),
  completedCount: z.number().int().min(0),
  /** Where it went from there. */
  rolledTo: z.object({ dueDate: z.coerce.date(), completedCount: z.number().int() }),
  /** Its steps that were done. */
  steps: z.array(z.object({ id: z.string(), completedAt: z.coerce.date().nullable() })).max(500),
  reminders: z
    .array(
      z.object({
        id: z.string(),
        triggerAt: z.coerce.date(),
        dispatchedAt: z.coerce.date().nullable(),
        snoozedFrom: z.coerce.date().nullish(),
      }),
    )
    .max(100),
}).refine((before) => before.completedCount < before.rolledTo.completedCount)
export type BeforeRoll = z.infer<typeof beforeRollSchema>

/** When a task starts that ends on another day: as many days before that as it did. */
function startFor(task: { startDate: Date | null; dueDate: Date | null }, end: Date | null) {
  if (!task.startDate || !task.dueDate || !end) return task.startDate
  return addDays(task.startDate, differenceInCalendarDays(end, task.dueDate))
}

/**
 * Mark a task complete. A recurring one with an occurrence left does not end: the
 * SAME row rolls forward to it, and stays in the horizon queries. `before` is what
 * that wrote over.
 *
 * `on` is the day that the client showed it on, "yyyy-MM-dd". Without that, one that was
 * finished in another tab or on the phone would be finished once more, for a day that
 * nobody has seen yet.
 */
export async function completeTask(userId: string, id: string, on?: string) {
  const task = await prisma.task.findFirst({
    where: { id, userId },
    include: {
      recurrence: true,
      reminders: { select: { id: true, triggerAt: true, dispatchedAt: true, snoozedFrom: true } },
    },
  })
  if (!task) throw notFound("Task not found")

  if (task.recurrence && on && task.dueDate && localDayKey(task.dueDate) !== on) {
    throw new ApiError(409, `This was finished already. It is on ${shortDay(localDayKey(task.dueDate))} now.`)
  }
  if (task.recurrence) {
    const { now } = await userClock()
    const today = dayDone(now)
    const anchor =
      task.recurrence.anchorMode === "completion" ? today : task.dueDate ?? task.startDate ?? today
    const next = computeNextOccurrence(task.recurrence, anchor, today)

    if (next) {
      const rolledTo = { dueDate: next.date, completedCount: next.number }

      // Move the reminders with the task and re-arm them; otherwise they stay
      // pinned to the occurrence that just passed and stay marked dispatched.
      const reminderMoves = shiftedReminders(
        task.reminders,
        task.dueDate ?? task.startDate,
        next.date,
      )
      const steps = await prisma.task.findMany({
        where: { parentTaskId: id, status: "completed" },
        select: { id: true, completedAt: true },
      })

      await prisma.$transaction([
        prisma.task.update({
          where: { id },
          data: {
            dueDate: rolledTo.dueDate,
            startDate: startFor(task, rolledTo.dueDate),
            status: "todo",
            completedAt: null,
          },
        }),
        prisma.recurrenceRule.update({
          where: { id: task.recurrence.id },
          data: { completedCount: rolledTo.completedCount },
        }),
        // Its steps are to be done again, too.
        prisma.task.updateMany({
          where: { parentTaskId: id, status: "completed" },
          data: { status: "todo", completedAt: null },
        }),
        ...reminderMoves.map((r) =>
          prisma.reminder.update({
            where: { id: r.id },
            data: { triggerAt: r.triggerAt, dispatchedAt: null, snoozedFrom: null },
          }),
        ),
      ])

      const before = {
        dueDate: task.dueDate,
        startDate: task.startDate,
        status: task.status,
        completedCount: task.recurrence.completedCount,
        rolledTo,
        steps,
        reminders: task.reminders,
      } as BeforeRoll
      const rolled = await prisma.task.findFirst({ where: { id, userId }, include: TASK_INCLUDE })
      return { recurred: true, before, task: serializeTask(rolled as RawTask, await actualMinFor(userId, id)) }
    }
  }

  await prisma.task.update({
    where: { id },
    data: { status: "completed", completedAt: task.completedAt ?? new Date() },
  })
  const done = await prisma.task.findFirst({ where: { id, userId }, include: TASK_INCLUDE })
  return { recurred: false, task: serializeTask(done as RawTask, await actualMinFor(userId, id)) }
}

/** Take back that a repeating task was finished, while nothing else has happened to it. */
export async function undoCompleteTask(userId: string, id: string, input: unknown) {
  const before = beforeRollSchema.parse(input)
  const task = await prisma.task.findFirst({ where: { id, userId }, include: { recurrence: true } })
  if (!task) throw notFound("Task not found")
  if (
    task.recurrence?.completedCount !== before.rolledTo.completedCount ||
    task.dueDate?.getTime() !== before.rolledTo.dueDate.getTime()
  ) {
    throw new ApiError(409, "This task was changed in the meantime.")
  }

  await prisma.$transaction([
    prisma.task.update({
      where: { id },
      data: { dueDate: before.dueDate, startDate: before.startDate, status: before.status },
    }),
    prisma.recurrenceRule.update({
      where: { id: task.recurrence.id },
      data: { completedCount: before.completedCount },
    }),
    ...before.steps.map((step) =>
      prisma.task.updateMany({
        where: { id: step.id, parentTaskId: id, userId },
        data: { status: "completed", completedAt: step.completedAt },
      }),
    ),
    ...before.reminders.map((r) =>
      prisma.reminder.updateMany({
        where: { id: r.id, taskId: id },
        data: { triggerAt: r.triggerAt, dispatchedAt: r.dispatchedAt, snoozedFrom: r.snoozedFrom ?? null },
      }),
    ),
  ])
}

const movesSchema = z
  .array(z.object({ id: z.string().min(1), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }))
  .min(1)
  .max(500)

/**
 * Put tasks on another day, straight from a list. Null takes the date away.
 *
 * Of a series only this one moves. In the form a new date moves them all, and there
 * the repeat is in front of the user; here, one tap on what is overdue would turn a
 * rent that is due on the 1st into one that is due on the 3rd, for good.
 *
 * What was set relative to the date stays that way: the start, and the reminders.
 */
export async function moveTasks(userId: string, input: unknown) {
  const to = new Map(movesSchema.parse(input).map((move) => [move.id, move.to]))
  const tasks = await prisma.task.findMany({
    where: { id: { in: [...to.keys()] }, userId },
    select: {
      id: true, dueDate: true, startDate: true, recurrenceId: true, postponed: true,
      reminders: { select: FOR_SHIFTING },
    },
  })
  if (tasks.length !== to.size) throw notFound("Task not found")

  const today = startOfDay((await userClock()).now)
  const writes = tasks.flatMap((task) => {
    const day = to.get(task.id)!
    const dueDate = parseDateInput(day)
    if (day && !dueDate) throw badRequest("Invalid date")
    return [
      prisma.task.update({
        where: { id: task.id },
        data: { dueDate, startDate: startFor(task, dueDate), ...putOff(task, dueDate, today) },
      }),
      ...reminderShifts(task.reminders, task.dueDate, dueDate).map((write) => prisma.reminder.update(write)),
    ]
  })
  await prisma.$transaction(writes)
}

/** Returns what restoreTask in trashService.ts needs to take it back. */
export async function deleteTask(userId: string, id: string) {
  const gone = await moveToTrash(userId, id)
  if (!gone) {
    // The same answer as the first time, or it could not be taken back any more.
    const trashId = await trashIdOf(userId, id)
    if (!trashId) throw notFound("Task not found")
    return { success: true, trashId }
  }
  // A client holds each step as its own row, so each needs its own tombstone.
  await recordTombstone(userId, "task", gone.taskIds)
  return { success: true, trashId: gone.trashId }
}

export async function reorderTask(userId: string, input: unknown) {
  const data = reorderSchema.parse(input)
  const existing = await prisma.task.findFirst({ where: { id: data.id, userId } })
  if (!existing) throw notFound("Task not found")

  // Moved to Completed is finished. If that rolled it forward, it is back in To Do,
  // where this position means nothing.
  if (data.newStatus === "completed" && existing.status !== "completed") {
    const completed = await completeTask(userId, data.id)
    if (completed.recurred) return completed
  }

  const task = await prisma.task.update({
    where: { id: data.id },
    data: {
      status: data.newStatus,
      order: data.newOrder,
      completedAt: isTerminalStatus(data.newStatus) ? existing.completedAt ?? new Date() : null,
    },
    include: TASK_INCLUDE,
  })
  return { recurred: false, before: undefined, task: serializeTask(task as RawTask, await actualMinFor(userId, data.id)) }
}
