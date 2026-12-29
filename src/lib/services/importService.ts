import { randomUUID } from "crypto"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { badRequest } from "@/lib/apiResponse"
import { startBy } from "@/lib/dateInput"
import { countsOf, noCounts, NOT_AN_EXPORT, type Imported } from "@/lib/exportFile"
import { MOST_TIMES, RECURRENCE_FREQS, type RecurrenceFreq } from "@/lib/recurrence"
import { canonicalizeQuery } from "@/lib/savedFilters"
import { normalizeTagName } from "@/lib/tags"
import { DEFAULT_PRIORITY, DEFAULT_STATUS, priorityRankOf, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/taskConstants"

/**
 * Add what an export holds (exportService.ts) to an account. Nothing that is there is
 * changed or taken away. All of it gets new ids, and all of it goes in, or none.
 *
 * A file may be from an older version, without what came later, or have been edited.
 * A row without what it cannot do without (a name, the day it was made, what kind of
 * session) is left out and counted. Anything else that makes no sense becomes what a
 * new row would have.
 *
 * What is there already is not added again: a list, tag or saved view of the same name;
 * a task, goal or habit of the same name made at the same moment, with all that hangs on
 * it; a focus session of the same kind that started at the same moment.
 */

// ---- What a row can be --------------------------------------------------------

const clean = z.string().transform((s) => s.replaceAll("\u0000", "")) // Postgres takes none
const id = clean
const named = clean.refine((s) => s.trim() !== "")
// A name that is indexed or compared: not longer than any that is typed.
const short = named.transform((s) => s.slice(0, 200))
const date = z.string().datetime({ offset: true }).transform((s) => new Date(s))
const orNull = <T extends z.ZodTypeAny>(type: T) => type.nullable().catch(null)
const oneOf = <T extends string>(values: readonly T[], otherwise: T) =>
  z.enum(values as [T, ...T[]]).catch(otherwise)
const int = z.number().int().min(-2_147_483_648).max(2_147_483_647)
const positive = int.min(1)
const amount = z.number().finite().min(0)
const text = orNull(clean)
const order = int.catch(0)
const madeAt = date.catch(() => new Date()) // where it does not tell two apart
const weekdays = z.array(z.number().int().min(0).max(6)).max(50).catch([])
const rows = z.array(z.unknown()).catch([])
const color = oneOf(["primary", "success", "warning", "danger"], "primary")

const listRow = z.object({ id, name: short, color: text, order, createdAt: madeAt })
const tagRow = listRow.extend({ name: clean.transform((s) => normalizeTagName(s).slice(0, 200)).refine(Boolean) })
const goalRow = z.object({
  id,
  title: named,
  createdAt: date,
  description: text,
  icon: clean.catch("🎯"),
  color,
  progressType: oneOf(["manual", "numeric", "tasks"], "manual"),
  targetValue: orNull(amount),
  currentValue: amount.catch(0),
  unit: text,
  manualProgress: int.min(0).max(100).catch(0),
  targetDate: orNull(date),
  status: oneOf(["active", "achieved", "archived"], "active"),
  order,
})
const habitRow = z.object({
  id,
  name: named,
  createdAt: date,
  icon: clean.catch("✅"),
  color,
  frequencyType: oneOf(["daily", "weekly"], "daily"),
  weekdays,
  weeklyTarget: int.min(1).max(7).catch(1),
  goalType: oneOf(["achieve", "amount"], "achieve"),
  targetAmount: z.number().finite().positive().nullable().catch(1),
  unit: text,
  archived: z.boolean().catch(false),
  order,
  checkIns: rows,
})
const checkInRow = z.object({ date, amount, createdAt: madeAt })
const taskRow = z.object({
  id,
  title: named,
  createdAt: date,
  description: text,
  status: oneOf(TASK_STATUSES, DEFAULT_STATUS),
  priority: oneOf(TASK_PRIORITIES, DEFAULT_PRIORITY),
  dueDate: orNull(date),
  startDate: orNull(date),
  isAllDay: z.boolean().catch(true),
  completedAt: orNull(date),
  timeEstimateMin: orNull(positive),
  estimatedPomos: orNull(positive),
  postponed: int.min(0).catch(0),
  order,
  parentTaskId: orNull(id),
  listId: orNull(id),
  goalId: orNull(id),
  tags: rows,
  reminders: rows,
  recurrence: z.unknown(),
})
// An end that makes no sense must not turn into no end: then there is no rule.
const ruleRow = z.object({
  freq: z.enum(RECURRENCE_FREQS as [RecurrenceFreq, ...RecurrenceFreq[]]),
  interval: positive.max(999).catch(1),
  byWeekday: weekdays,
  anchorMode: oneOf(["due", "completion"], "due"),
  anchorDate: orNull(date),
  until: date.nullish(),
  count: positive.nullish(),
  completedCount: int.min(0).catch(0),
  createdAt: madeAt,
}).transform((rule) => ({
  ...rule,
  // Not more to go than can be typed.
  count: rule.count && Math.min(rule.count, rule.completedCount + MOST_TIMES),
}))
const reminderRow = z.object({ triggerAt: date, dispatchedAt: orNull(date), snoozedFrom: orNull(date) })
const sessionRow = z.object({
  type: z.enum(["pomodoro", "short-break", "long-break"]),
  status: z.enum(["running", "completed", "cancelled"]),
  duration: int.min(0).max(24 * 60 * 60),
  startTime: date,
  endTime: orNull(date),
  taskId: orNull(id),
  createdAt: orNull(date),
})
const viewRow = z.object({ name: short, query: clean.catch(""), order, createdAt: madeAt })
const tagRef = z.object({ id, name: tagRow.shape.name })

type TaskRow = z.output<typeof taskRow>

// ---- Adding it ----------------------------------------------------------------

/** Rows in one statement. Postgres takes 65535 values, and the widest has some twenty. */
const CHUNK = 500

async function insert<T>(model: { createMany(args: { data: T[] }): PromiseLike<unknown> }, data: T[]) {
  for (let i = 0; i < data.length; i += CHUNK) await model.createMany({ data: data.slice(i, i + CHUNK) })
}

const sameAs = (at: Date, name: string) => `${at.getTime()} ${name}`

export async function importExport(userId: string, data: unknown): Promise<Imported> {
  if (!countsOf(data)) throw badRequest(NOT_AN_EXPORT)
  const file = data as Record<string, unknown>
  return prisma.$transaction((tx) => add(tx, userId, file), { maxWait: 10_000, timeout: 120_000 })
}

async function add(tx: Prisma.TransactionClient, userId: string, file: Record<string, unknown>): Promise<Imported> {
  // Or the same file, sent twice at once, would find nothing there both times.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`

  const added = noCounts()
  const already = noCounts()
  let unreadable = 0
  const read = <T extends z.ZodTypeAny>(given: unknown, schema: T): z.output<T>[] =>
    (Array.isArray(given) ? given : []).flatMap((row) => {
      const parsed = schema.safeParse(row)
      if (parsed.success) return [parsed.data]
      unreadable++
      return []
    })
  const now = new Date()
  const mine = { where: { userId } }

  // Lists: by name, the first of a name in the file for the first of it here.
  const listsHere = await tx.list.findMany({ ...mine, select: { id: true, name: true }, orderBy: { order: "asc" } })
  const listIds = new Map<string, string>()
  const newLists: Prisma.ListCreateManyInput[] = []
  for (const { id: old, ...list } of read(file.lists, listRow)) {
    const at = listsHere.findIndex((here) => here.name === list.name)
    if (at >= 0) {
      listIds.set(old, listsHere.splice(at, 1)[0].id)
      already.lists++
    } else {
      const made = randomUUID()
      listIds.set(old, made)
      newLists.push({ ...list, id: made, userId })
    }
  }

  // Tags: one of a name.
  const tagsHere = await tx.tag.findMany({ ...mine, select: { id: true, name: true } })
  const tagsByName = new Map(tagsHere.map((tag) => [tag.name, tag.id]))
  const tagIds = new Map<string, string>()
  const newTags: Prisma.TagCreateManyInput[] = []
  const tagNamed = (name: string, given: Partial<Prisma.TagCreateManyInput> = {}) => {
    let found = tagsByName.get(name)
    if (!found) {
      found = randomUUID()
      tagsByName.set(name, found)
      newTags.push({ ...given, id: found, name, userId })
    }
    return found
  }
  for (const { id: old, name, ...tag } of read(file.tags, tagRow)) {
    if (tagsByName.has(name)) already.tags++
    tagIds.set(old, tagNamed(name, tag))
  }

  const goalsHere = await tx.goal.findMany({ ...mine, select: { id: true, title: true, createdAt: true } })
  const goalsBy = new Map(goalsHere.map((goal) => [sameAs(goal.createdAt, goal.title), goal.id]))
  const goalIds = new Map<string, string>()
  const newGoals: Prisma.GoalCreateManyInput[] = []
  for (const { id: old, ...goal } of read(file.goals, goalRow)) {
    const here = goalsBy.get(sameAs(goal.createdAt, goal.title))
    if (here) already.goals++
    const made = here ?? randomUUID()
    goalIds.set(old, made)
    if (!here) newGoals.push({ ...goal, id: made, userId })
  }

  // Tasks: each after the one that it is a step of.
  const tasksHere = await tx.task.findMany({ ...mine, select: { title: true, createdAt: true } })
  const tasksBy = new Set(tasksHere.map((task) => sameAs(task.createdAt, task.title)))
  const inFile = new Map<string, TaskRow>()
  const unread = new Set<unknown>()
  for (const row of file.tasks as unknown[]) {
    const parsed = taskRow.safeParse(row)
    if (parsed.success && !inFile.has(parsed.data.id)) inFile.set(parsed.data.id, parsed.data)
    else {
      unreadable++
      if (!parsed.success) unread.add((row as { id?: unknown } | null)?.id)
    }
  }

  /** For each task of the file: its new id, or why it is left out. */
  const fates = new Map<string, { id: string } | "already" | "unreadable">()
  const newTasks: Prisma.TaskCreateManyInput[] = []
  const newRules: Prisma.RecurrenceRuleCreateManyInput[] = []
  const newTaskTags: Prisma.TaskTagCreateManyInput[] = []
  const newReminders: Prisma.ReminderCreateManyInput[] = []

  const place = (task: TaskRow, above: Set<string>): { id: string } | "already" | "unreadable" => {
    const known = fates.get(task.id)
    if (known) return known
    let fate: { id: string } | "already" | "unreadable" | undefined
    let parentTaskId: string | null = null
    const parent = task.parentTaskId ? inFile.get(task.parentTaskId) : undefined
    if (above.has(task.id) || (!parent && unread.has(task.parentTaskId))) fate = "unreadable"
    else if (parent) {
      const of = place(parent, above.add(task.id))
      if (typeof of === "string") fate = of
      else parentTaskId = of.id
    }
    fate ??= tasksBy.has(sameAs(task.createdAt, task.title)) ? "already" : { id: randomUUID() }
    // A task in a circle has had its say further down.
    if (fates.has(task.id)) return fates.get(task.id)!
    fates.set(task.id, fate)
    if (fate === "already") already.tasks++
    else if (fate === "unreadable") unreadable++
    else create(task, fate.id, parentTaskId)
    return fate
  }

  const create = (task: TaskRow, made: string, parentTaskId: string | null) => {
    const { id: _, parentTaskId: __, listId, goalId, tags, reminders, recurrence, startDate, ...rest } = task
    const rule = recurrence == null ? undefined : read([recurrence], ruleRow)[0]
    const recurrenceId = rule ? randomUUID() : null
    if (rule) newRules.push({ ...rule, id: recurrenceId!, userId })
    newTasks.push({
      ...rest,
      id: made,
      userId,
      priorityRank: priorityRankOf(rest.priority),
      startDate: startBy(startDate, rest.dueDate),
      parentTaskId,
      listId: (listId && listIds.get(listId)) || null,
      goalId: (goalId && goalIds.get(goalId)) || null,
      recurrenceId,
    })
    const its = read(tags, tagRef).map((tag) => tagIds.get(tag.id) ?? tagNamed(tag.name))
    newTaskTags.push(...[...new Set(its)].map((tagId) => ({ taskId: made, tagId })))
    for (const { triggerAt, dispatchedAt, snoozedFrom } of read(reminders, reminderRow)) {
      newReminders.push({
        userId,
        taskId: made,
        triggerAt,
        snoozedFrom,
        // What is over must not ring now.
        dispatchedAt: dispatchedAt ?? (triggerAt <= now ? now : null),
      })
    }
  }
  for (const task of inFile.values()) place(task, new Set())

  const habitsHere = await tx.habit.findMany({ ...mine, select: { name: true, createdAt: true } })
  const habitsBy = new Set(habitsHere.map((habit) => sameAs(habit.createdAt, habit.name)))
  const newHabits: Prisma.HabitCreateManyInput[] = []
  const newCheckIns: Prisma.HabitCheckInCreateManyInput[] = []
  for (const { id: _, checkIns, ...habit } of read(file.habits, habitRow)) {
    if (habitsBy.has(sameAs(habit.createdAt, habit.name))) {
      already.habits++
      continue
    }
    const habitId = randomUUID()
    newHabits.push({ ...habit, id: habitId, userId })
    // One for a day, as the database has it.
    const days = new Map(read(checkIns, checkInRow).map((c) => [c.date.toISOString().slice(0, 10), c]))
    for (const [day, checkIn] of days) newCheckIns.push({ ...checkIn, habitId, date: new Date(day) })
  }

  const sessionsHere = await tx.focusSession.findMany({ ...mine, select: { type: true, startTime: true } })
  const sessionsBy = new Set(sessionsHere.map((s) => sameAs(s.startTime, s.type)))
  const newSessions: Prisma.FocusSessionCreateManyInput[] = []
  for (const { taskId, ...session } of read(file.focusSessions, sessionRow)) {
    const fate = taskId ? fates.get(taskId) ?? (unread.has(taskId) ? "unreadable" : undefined) : undefined
    if (fate === "unreadable") unreadable++
    else if (fate === "already" || sessionsBy.has(sameAs(session.startTime, session.type))) already.focusSessions++
    else {
      // One that was under way would be taken up again by the timer here.
      const running = session.status === "running"
      newSessions.push({
        ...session,
        userId,
        taskId: fate?.id ?? null,
        status: running ? "cancelled" : session.status,
        endTime: running ? session.endTime ?? session.startTime : session.endTime,
        createdAt: session.createdAt ?? session.startTime,
      })
    }
  }

  const viewsHere = await tx.savedFilter.findMany({ ...mine, select: { name: true } })
  const viewNames = new Set(viewsHere.map((view) => view.name))
  const newViews: Prisma.SavedFilterCreateManyInput[] = []
  for (const view of read(file.savedFilters, viewRow)) {
    if (viewNames.has(view.name)) {
      already.savedFilters++
      continue
    }
    viewNames.add(view.name)
    // It names lists and tags by the ids they had.
    const query = new URLSearchParams(canonicalizeQuery(view.query))
    const list = query.get("list")
    if (list) query.set("list", listIds.get(list) ?? list)
    const tags = query.get("tags")
    if (tags) query.set("tags", tags.split(",").map((tag) => tagIds.get(tag) ?? tag).join(","))
    newViews.push({ ...view, query: query.toString(), userId })
  }

  // What others point to goes first.
  await insert(tx.list, newLists)
  await insert(tx.tag, newTags)
  await insert(tx.goal, newGoals)
  await insert(tx.recurrenceRule, newRules)
  await insert(tx.task, newTasks)
  await insert(tx.taskTag, newTaskTags)
  await insert(tx.reminder, newReminders)
  await insert(tx.habit, newHabits)
  await insert(tx.habitCheckIn, newCheckIns)
  await insert(tx.focusSession, newSessions)
  await insert(tx.savedFilter, newViews)

  Object.assign(added, {
    lists: newLists.length,
    tags: newTags.length,
    tasks: newTasks.length,
    habits: newHabits.length,
    goals: newGoals.length,
    focusSessions: newSessions.length,
    savedFilters: newViews.length,
  })
  return { added, already, unreadable }
}
