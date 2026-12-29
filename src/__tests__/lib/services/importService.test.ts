/**
 * @jest-environment node
 */
/**
 * Adding an export to an account. That a real account comes out the same is in
 * e2e/import.spec.ts, on a real database; here are the rules.
 */
import { importExport } from "@/lib/services/importService"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

type Row = Record<string, unknown>
const MODELS = ["list", "tag", "goal", "recurrenceRule", "task", "taskTag", "reminder", "habit", "habitCheckIn", "focusSession", "savedFilter"]
let db: Record<string, Row[]>

beforeEach(() => {
  jest.resetAllMocks()
  db = Object.fromEntries(MODELS.map((model) => [model, []]))
  for (const model of MODELS) {
    prisma[model] = {
      findMany: jest.fn(async ({ where }) => db[model].filter((row) => row.userId === where.userId)),
      createMany: jest.fn(async ({ data }) => void db[model].push(...data)),
    }
  }
  prisma.$executeRaw = jest.fn()
  prisma.$transaction = jest.fn((run) => run(prisma))
})

const AT = "2026-10-01T08:00:00.000Z"
const day = (d: string) => `${d}T00:00:00.000Z`
const task = (id: string, given: Row = {}) => ({
  id, userId: "old", title: id, description: null, status: "todo", priority: "medium", priorityRank: 2,
  dueDate: null, startDate: null, isAllDay: true, completedAt: null, timeEstimateMin: null, estimatedPomos: null,
  order: 10, parentTaskId: null, listId: null, goalId: null, recurrenceId: null, recurrence: null, reminders: [], tags: [],
  createdAt: AT, updatedAt: AT, ...given,
})
const file = (parts: Row = {}) => ({ formatVersion: 1, exportedAt: AT, tasks: [], ...parts })

const everything = () =>
  file({
    lists: [{ id: "L", name: "Work", color: "primary", order: 1, createdAt: AT }],
    tags: [{ id: "G", name: "mail", color: null, order: 0, createdAt: AT }],
    goals: [{ id: "O", title: "Grow", progressType: "tasks", targetDate: day("2027-01-01"), createdAt: AT }],
    habits: [{ id: "H", name: "Read", createdAt: AT, checkIns: [{ id: "C", habitId: "H", date: day("2026-10-02"), amount: 2, createdAt: AT }] }],
    tasks: [
      task("step", { parentTaskId: "top", createdAt: "2026-10-01T09:00:00.000Z" }),
      task("top", {
        listId: "L", goalId: "O", tags: [{ id: "G", name: "mail" }], dueDate: day("2030-01-31"), recurrenceId: "R",
        recurrence: { id: "R", userId: "old", freq: "monthly", interval: 1, byWeekday: [], anchorMode: "due", anchorDate: day("2030-01-31"), until: null, count: 5, completedCount: 2, createdAt: AT },
        reminders: [{ id: "M", triggerAt: "2030-01-30T09:00:00.000Z", dispatchedAt: null }],
      }),
    ],
    focusSessions: [
      { id: "F", type: "pomodoro", status: "completed", duration: 1500, startTime: AT, endTime: "2026-10-01T08:25:00.000Z", taskId: "top" },
      { id: "F2", type: "short-break", status: "completed", duration: 300, startTime: "2026-10-01T09:00:00.000Z", endTime: null, taskId: null },
    ],
    savedFilters: [{ id: "V", name: "Mail at work", query: "list=L&tags=G&priority=high", order: 10, createdAt: AT }],
  })

const by = (model: string, key: string, value: string) => db[model].find((row) => row[key] === value)!

it("adds everything under new ids, with every reference led to them", async () => {
  const result = await importExport("u1", everything())
  expect(result).toEqual({
    added: { lists: 1, tags: 1, tasks: 2, habits: 1, goals: 1, focusSessions: 2, savedFilters: 1 },
    already: { lists: 0, tags: 0, tasks: 0, habits: 0, goals: 0, focusSessions: 0, savedFilters: 0 },
    unreadable: 0,
  })
  const [list, tag, goal, habit, rule] = ["list", "tag", "goal", "habit", "recurrenceRule"].map((m) => db[m][0])
  const top = by("task", "title", "top")
  const step = by("task", "title", "step")
  for (const row of [list, tag, goal, habit, rule, top, step]) expect(["L", "G", "O", "H", "R", "top", "step"]).not.toContain(row.id)
  expect(top).toMatchObject({ userId: "u1", listId: list.id, goalId: goal.id, recurrenceId: rule.id, createdAt: new Date(AT) })
  expect(step).toMatchObject({ parentTaskId: top.id, recurrenceId: null })
  expect(db.task.indexOf(top)).toBeLessThan(db.task.indexOf(step)) // the database wants it there first
  expect(rule).toMatchObject({ userId: "u1", freq: "monthly", count: 5, completedCount: 2, anchorDate: new Date(day("2030-01-31")) })
  expect(db.taskTag).toEqual([{ taskId: top.id, tagId: tag.id }])
  expect(db.reminder[0]).toMatchObject({ userId: "u1", taskId: top.id, dispatchedAt: null })
  expect(db.habitCheckIn[0]).toMatchObject({ habitId: habit.id, amount: 2, date: new Date(day("2026-10-02")) })
  expect(db.focusSession.map((s) => s.taskId)).toEqual([top.id, null])
  for (const [row] of [db.list, db.tag, db.goal, db.habit, db.recurrenceRule, db.savedFilter]) expect(row.createdAt).toEqual(new Date(AT))
  expect(db.savedFilter[0].query).toBe(`priority=high&list=${list.id}&tags=${tag.id}`)
  for (const model of MODELS.filter((m) => m !== "taskTag" && m !== "habitCheckIn")) {
    for (const row of db[model]) expect(row.userId).toBe("u1")
  }
  // The phone asks for what changed since it last looked.
  expect(top.updatedAt).toBeUndefined()
})

it("asks only for what is of this account, and lets one import of it at a time", async () => {
  await importExport("u1", everything())
  for (const model of ["list", "tag", "goal", "task", "habit", "focusSession", "savedFilter"]) {
    expect(prisma[model].findMany.mock.calls[0][0].where).toEqual({ userId: "u1" })
  }
  expect(prisma.$executeRaw.mock.calls[0].join()).toContain("pg_advisory_xact_lock")
  expect(prisma.$transaction).toHaveBeenCalledTimes(1)
})

it("doubles nothing the second time, and says what was there", async () => {
  await importExport("u1", everything())
  const rows = JSON.stringify(db)
  const result = await importExport("u1", everything())
  expect(JSON.stringify(db)).toBe(rows)
  expect(result.added).toEqual({ lists: 0, tags: 0, tasks: 0, habits: 0, goals: 0, focusSessions: 0, savedFilters: 0 })
  expect(result.already).toEqual({ lists: 1, tags: 1, tasks: 2, habits: 1, goals: 1, focusSessions: 2, savedFilters: 1 })
})

it("leaves out what hangs on a task that is there, but not a task of the same name from another time", async () => {
  db.task.push({ id: "mine", userId: "u1", title: "top", createdAt: new Date(AT) })
  const given = everything()
  given.tasks = [...(given.tasks as never[]), task("top", { id: "later", createdAt: "2026-11-01T00:00:00.000Z" }) as never]
  const result = await importExport("u1", given)
  expect(result.added.tasks).toBe(1)
  expect(result.already.tasks).toBe(2) // itself and its step
  expect(db.reminder).toEqual([])
  expect(db.recurrenceRule).toEqual([])
  expect(db.focusSession.map((s) => s.type)).toEqual(["short-break"])
})

it("uses the lists, tags, goals and views that are there by name", async () => {
  db.list.push({ id: "my-list", userId: "u1", name: "Work" })
  db.tag.push({ id: "my-tag", userId: "u1", name: "mail" })
  db.goal.push({ id: "my-goal", userId: "u1", title: "Grow", createdAt: new Date(AT) })
  db.savedFilter.push({ id: "my-view", userId: "u1", name: "Mail at work" })
  const result = await importExport("u1", everything())
  expect(by("task", "title", "top")).toMatchObject({ listId: "my-list", goalId: "my-goal" })
  expect(db.taskTag[0].tagId).toBe("my-tag")
  expect(result.already).toMatchObject({ lists: 1, tags: 1, goals: 1, savedFilters: 1 })
  expect([db.list, db.tag, db.goal, db.savedFilter].map((rows) => rows.length)).toEqual([1, 1, 1, 1])
})

it("keeps apart two lists of one name, also the second time", async () => {
  const lists = [{ id: "a", name: "Work" }, { id: "b", name: "Work" }]
  const given = file({ lists, tasks: [task("x", { listId: "a" }), task("y", { listId: "b" })] })
  await importExport("u1", given)
  expect(db.list).toHaveLength(2)
  expect(db.task[0].listId).not.toBe(db.task[1].listId)
  // and a task that was not there yet goes to the second, as before.
  const more = file({ lists, tasks: [task("z", { listId: "b" })] })
  expect((await importExport("u1", more)).already.lists).toBe(2)
  expect(db.list).toHaveLength(2)
  expect(by("task", "title", "z").listId).toBe(by("task", "title", "y").listId)
})

it("does not let reminders that are over ring", async () => {
  await importExport("u1", file({ tasks: [task("t", { reminders: [
    { triggerAt: "2020-01-01T09:00:00.000Z", dispatchedAt: null },
    { triggerAt: "2020-01-02T09:00:00.000Z", dispatchedAt: "2020-01-02T09:00:05.000Z" },
    { triggerAt: "2090-01-01T09:00:00.000Z", dispatchedAt: null },
  ] })] }))
  const [missed, rung, ahead] = db.reminder.map((r) => r.dispatchedAt as Date | null)
  expect(Date.now() - missed!.getTime()).toBeLessThan(5000)
  expect(rung).toEqual(new Date("2020-01-02T09:00:05.000Z"))
  expect(ahead).toBeNull()
})

it("keeps how often a task was put off, and when a reminder was to ring at first", async () => {
  const snoozedFrom = "2030-01-30T09:00:00.000Z"
  await importExport("u1", file({ tasks: [
    task("t", { postponed: 3, reminders: [{ id: "M", triggerAt: "2030-01-30T10:00:00.000Z", snoozedFrom, dispatchedAt: null }] }),
    task("u", { createdAt: "2026-10-02T08:00:00.000Z" }), // from before that was counted
  ] }))
  expect(db.task.map((t) => t.postponed)).toEqual([3, 0])
  expect(db.reminder[0].snoozedFrom).toEqual(new Date(snoozedFrom))
})

it("takes an export from before there was all this", async () => {
  const old = { formatVersion: 1, tasks: [{ id: "a", title: "Milk", createdAt: AT }], someThingNew: 1 }
  const result = await importExport("u1", old)
  expect(result).toMatchObject({ added: { tasks: 1 }, unreadable: 0 })
  expect(db.task[0]).toMatchObject({
    status: "todo", priority: "medium", priorityRank: 2, order: 0, dueDate: null, isAllDay: true, listId: null,
  })
})

it("leaves out a row that cannot be understood, with what hangs on it, and says how many", async () => {
  const result = await importExport("u1", file({
    tasks: [
      task("untitled", { title: "  " }),
      task("undated", { createdAt: "yesterday" }),
      task("child", { parentTaskId: "untitled" }),
      task("loop1", { parentTaskId: "loop2" }),
      task("loop2", { parentTaskId: "loop1" }),
      task("twice"),
      task("twice"),
      "rubbish",
    ],
    habits: [{ id: "H", name: "Read", createdAt: AT, checkIns: [{ date: "2026-02-31T00:00:00.000Z", amount: 1 }, { date: day("2026-10-02"), amount: "lots" }] }],
    focusSessions: [
      { type: "nap", status: "completed", duration: 60, startTime: AT },
      { type: "pomodoro", status: "paused", duration: 60, startTime: AT },
      { type: "pomodoro", status: "completed", duration: 1e12, startTime: AT },
      { type: "pomodoro", status: "completed", duration: 60, startTime: AT, taskId: "undated" },
    ],
  }))
  expect(db.task.map((t) => t.title)).toEqual(["twice"])
  expect(db.habitCheckIn).toEqual([])
  expect(db.focusSession).toEqual([])
  expect(result.unreadable).toBe(13)
})

it("has no rule go on for longer than one that can be typed", async () => {
  const ends = async (recurrence: object) => {
    db.recurrenceRule = []
    db.task = []
    await importExport("u1", file({ tasks: [task("t", { recurrence: { freq: "daily", createdAt: AT, ...recurrence } })] }))
    return db.recurrenceRule.map((rule) => rule.count ?? null)
  }
  expect(await ends({ count: 2_000_000_000, completedCount: 7 })).toEqual([1006]) // 999 to go
  expect(await ends({ count: 1500, completedCount: 501 })).toEqual([1500])
  expect(await ends({ count: 3 })).toEqual([3])
  expect(await ends({ count: null, completedCount: 7 })).toEqual([null])
  expect(await ends({ completedCount: 7 })).toEqual([null])
})

it("puts what a new row would have where a value makes no sense", async () => {
  await importExport("u1", file({
    tasks: [task("t", {
      status: "doing", priority: "urgent", dueDate: "2026-13-01T00:00:00.000Z", order: 1.5, timeEstimateMin: -5,
      description: "a\u0000b", parentTaskId: "nowhere", listId: "nowhere", goalId: "nowhere",
      recurrence: { freq: "monthly", until: "soon" }, reminders: [{ triggerAt: "never" }],
    })],
    goals: [{ id: "g", title: "G", createdAt: AT, status: "paused", manualProgress: 500 }],
  }))
  expect(db.task[0]).toMatchObject({
    status: "todo", priority: "medium", priorityRank: 2, dueDate: null, order: 0, timeEstimateMin: null,
    description: "ab", parentTaskId: null, listId: null, goalId: null, recurrenceId: null,
  })
  expect(db.recurrenceRule).toEqual([]) // one that ends on no day we know would never end
  expect(db.reminder).toEqual([])
  expect(db.goal[0]).toMatchObject({ status: "active", manualProgress: 0 })
})

it("keeps to what the app keeps to: the rank, the start, one of each", async () => {
  await importExport("u1", file({
    tags: [{ id: "a", name: "home, garden" }],
    tasks: [task("t", {
      priority: "high", priorityRank: 0, dueDate: day("2030-01-10"), startDate: day("2030-01-20"),
      tags: [{ id: "a", name: "home, garden" }, { id: "a", name: "home, garden" }],
      recurrence: { freq: "daily", count: "many" },
    })],
    habits: [{ id: "H", name: "Read", createdAt: AT, checkIns: [{ date: day("2026-10-02"), amount: 1 }, { date: day("2026-10-02"), amount: 3 }] }],
    savedFilters: [{ name: "Same", query: "priority=low" }, { name: "Same", query: "priority=high" }],
  }))
  expect(db.task[0]).toMatchObject({ priorityRank: 3, startDate: new Date(day("2030-01-10")) })
  expect(db.tag.map((t) => t.name)).toEqual(["home garden"])
  expect(db.taskTag).toHaveLength(1)
  expect(db.habitCheckIn.map((c) => c.amount)).toEqual([3])
  expect(db.savedFilter).toHaveLength(1)
  expect(db.recurrenceRule).toEqual([])
})

it("keeps when a session was written down", async () => {
  const session = { type: "pomodoro", status: "completed", duration: 60, startTime: AT }
  await importExport("u1", file({ focusSessions: [{ ...session, createdAt: "2026-10-01T08:00:07.000Z" }] }))
  expect(db.focusSession[0].createdAt).toEqual(new Date("2026-10-01T08:00:07.000Z"))
})

it("does not start a timer for a session that was running", async () => {
  await importExport("u1", file({ focusSessions: [{ type: "pomodoro", status: "running", duration: 1500, startTime: AT }] }))
  expect(db.focusSession[0]).toMatchObject({ status: "cancelled", endTime: new Date(AT) })
})

it("refuses what is something else", async () => {
  for (const data of [null, 3, [], {}, { tasks: [] }, { formatVersion: 2, tasks: [] }, { formatVersion: 1 }, { formatVersion: 1, tasks: {} }]) {
    await expect(importExport("u1", data)).rejects.toMatchObject({ status: 400, message: "This is not a FocusFlow export." })
  }
  expect(prisma.$transaction).not.toHaveBeenCalled()
})

it("writes thousands of rows in parts, and gives the transaction time for it", async () => {
  await importExport("u1", file({ tasks: Array.from({ length: 2300 }, (_, i) => task(`t${i}`)) }))
  expect(prisma.task.createMany.mock.calls.map(([{ data }]: [{ data: Row[] }]) => data.length)).toEqual([500, 500, 500, 500, 300])
  expect(prisma.$transaction.mock.calls[0][1].timeout).toBeGreaterThanOrEqual(60_000)
})
