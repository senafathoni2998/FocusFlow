/**
 * taskService: the mobile API's task domain logic. Exercises ownership checks,
 * create defaults, recurrence-vs-terminal completion, and reorder completedAt sync
 * against the global Prisma mock (extended here with the models this service uses).
 */
jest.mock("next/server", () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
}))

import {
  createTask,
  completeTask,
  getTaskById,
  moveTasks,
  reorderTask,
  doneToday,
  putOff,
  tasksForToday,
  tasksToPlan,
  undoCompleteTask,
  updateTask,
} from "@/lib/services/taskService"
import { localDayKey } from "@/lib/habitStats"
import { ZodError } from "zod"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

beforeEach(() => {
  // resetAllMocks (not clearAllMocks) also drains mockResolvedValueOnce queues, so
  // an over-queued value from one test can't leak into the next.
  jest.resetAllMocks()
  prisma.task.aggregate = jest.fn().mockResolvedValue({ _max: { order: 40 } })
  prisma.list = { findFirst: jest.fn() }
  prisma.goal = { findFirst: jest.fn() }
  prisma.recurrenceRule = { create: jest.fn(), update: jest.fn(), delete: jest.fn().mockResolvedValue({}) }
  prisma.$transaction = jest.fn().mockResolvedValue([])
  prisma.focusSession.findMany = jest.fn().mockResolvedValue([])
})

describe("taskService.createTask", () => {
  it("creates a task at spaced order with default priority + flattened tags", async () => {
    prisma.task.create.mockResolvedValue({
      id: "t1",
      title: "Write report",
      priority: "medium",
      tags: [{ tag: { id: "tag1", name: "work" } }],
    })

    const task = await createTask("u1", { title: "Write report", tags: ["work"] })

    const arg = prisma.task.create.mock.calls[0][0].data
    expect(arg.order).toBe(50) // max 40 + 10
    expect(arg.priority).toBe("medium")
    expect(arg.priorityRank).toBe(2)
    expect(arg.userId).toBe("u1")
    expect(task.tags).toEqual([{ id: "tag1", name: "work" }])
    expect(task.actualMin).toBe(0)
  })

  it("rejects a missing title (validation)", async () => {
    await expect(createTask("u1", { title: "" })).rejects.toBeDefined()
    expect(prisma.task.create).not.toHaveBeenCalled()
  })

  it("404s when the parent task is not owned", async () => {
    prisma.task.findFirst.mockResolvedValue(null)
    await expect(createTask("u1", { title: "sub", parentTaskId: "foreign" })).rejects.toMatchObject({
      status: 404,
    })
    expect(prisma.task.create).not.toHaveBeenCalled()
  })

  it("404s when the list is not owned", async () => {
    prisma.list.findFirst.mockResolvedValue(null)
    await expect(createTask("u1", { title: "x", listId: "foreign" })).rejects.toMatchObject({
      status: 404,
    })
  })

  it("404s when the goal is not owned", async () => {
    prisma.goal.findFirst.mockResolvedValue(null)
    await expect(createTask("u1", { title: "x", goalId: "foreign" })).rejects.toMatchObject({
      status: 404,
    })
  })
})

describe("taskService.completeTask", () => {
  it("completes a non-recurring task (recurred:false, terminal completedAt)", async () => {
    prisma.task.findFirst
      .mockResolvedValueOnce({ id: "t1", recurrence: null, completedAt: null, dueDate: null, startDate: null })
      .mockResolvedValueOnce({ id: "t1", status: "completed", tags: [] })
    prisma.task.update.mockResolvedValue({})

    const res = await completeTask("u1", "t1")
    expect(res.recurred).toBe(false)
    expect(res.task.id).toBe("t1")
    const updateArg = prisma.task.update.mock.calls[0][0].data
    expect(updateArg.status).toBe("completed")
    expect(updateArg.completedAt).toBeInstanceOf(Date)
  })

  it("rolls a recurring task forward instead of completing (recurred:true)", async () => {
    prisma.task.findFirst
      .mockResolvedValueOnce({
        id: "t1",
        dueDate: new Date("2026-01-01T00:00:00"),
        startDate: null,
        completedAt: null,
        recurrence: {
          id: "r1",
          freq: "daily",
          interval: 1,
          anchorMode: "due",
          completedCount: 0,
          count: null,
          until: null,
          anchorDate: new Date("2026-01-01T00:00:00"),
        },
      })
      .mockResolvedValueOnce({ id: "t1", status: "todo", tags: [] })

    const res = await completeTask("u1", "t1")
    expect(res.recurred).toBe(true)
    expect(prisma.$transaction).toHaveBeenCalled()
    // Its steps are to be done again, too.
    expect(prisma.task.updateMany).toHaveBeenCalledWith({
      where: { parentTaskId: "t1", status: "completed" },
      data: { status: "todo", completedAt: null },
    })
  })

  it("has a daily one that was late for a week go on tomorrow, and not catch up day by day", async () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 14) })
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", dueDate: new Date(2026, 11, 20), startDate: null,
      recurrence: { id: "r1", freq: "daily", interval: 1, anchorMode: "due", completedCount: 3 },
    })
    await completeTask("u1", "t1")
    expect(prisma.task.update.mock.calls[0][0].data.dueDate).toEqual(new Date(2026, 11, 29))
    jest.useRealTimers()
  })

  it("refuses one that has gone on since it was shown, and says where it is", async () => {
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", dueDate: new Date(2027, 0, 4), startDate: null,
      recurrence: { id: "r1", freq: "weekly", anchorDate: new Date(2026, 11, 28), completedCount: 1 },
    })
    await expect(completeTask("u1", "t1", "2026-12-28")).rejects.toMatchObject({
      status: 409, message: "This was finished already. It is on Mon, Jan 4 now.",
    })
    expect(prisma.$transaction).not.toHaveBeenCalled()
    await completeTask("u1", "t1", "2027-01-04")
    expect(prisma.$transaction).toHaveBeenCalled()
  })

  it("takes a night owl's daily task for yesterday's: today's is still to come", async () => {
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", dueDate: new Date(2026, 11, 27), startDate: null, recurrence: { id: "r1", freq: "daily", completedCount: 3 },
    })
    const nextAt = async (hour: number) => {
      jest.useFakeTimers({ now: new Date(2026, 11, 28, hour, 10) })
      prisma.task.update.mockClear()
      await completeTask("u1", "t1")
      jest.useRealTimers()
      return prisma.task.update.mock.calls[0][0].data.dueDate
    }
    expect(await nextAt(0)).toEqual(new Date(2026, 11, 28))
    expect(await nextAt(8)).toEqual(new Date(2026, 11, 29))
  })

  it("counts the ones it skipped, or the next would be offered twice", async () => {
    // Every Monday since December 7th. The one of the 28th was put off to January 5th,
    // past the one of the 4th. The next, on the 11th, was done on the Saturday before.
    const rule = { id: "r1", freq: "weekly", interval: 1, anchorMode: "due", anchorDate: new Date(2026, 11, 7) }
    const finish = async (dueDate: Date, completedCount: number) => {
      jest.clearAllMocks()
      prisma.task.findFirst.mockResolvedValue({ id: "t1", dueDate, startDate: null, recurrence: { ...rule, completedCount } })
      await completeTask("u1", "t1")
      return [prisma.task.update.mock.calls[0][0].data.dueDate, prisma.recurrenceRule.update.mock.calls[0][0].data]
    }
    expect(await finish(new Date(2027, 0, 5), 3)).toEqual([new Date(2027, 0, 11), { completedCount: 5 }])
    expect(await finish(new Date(2027, 0, 9), 5)).toEqual([new Date(2027, 0, 18), { completedCount: 6 }])
  })

  it("keeps the days between start and end, also over a night that is an hour shorter", async () => {
    // It only is in some places: TZ=Europe/Berlin npx jest taskService
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", startDate: new Date(2027, 2, 21), dueDate: new Date(2027, 2, 22),
      // Not daily: once that day is over, such a one would go on after today.
      recurrence: { id: "r1", freq: "weekly", interval: 1, completedCount: 0 },
    })
    await completeTask("u1", "t1")
    expect(prisma.task.update.mock.calls[0][0].data).toMatchObject({
      startDate: new Date(2027, 2, 28), dueDate: new Date(2027, 2, 29),
    })
  })

  it("404s a task the user doesn't own", async () => {
    prisma.task.findFirst.mockResolvedValue(null)
    await expect(completeTask("u1", "t1")).rejects.toMatchObject({ status: 404 })
  })
})

describe("taskService.undoCompleteTask", () => {
  // Every Monday since December 7th 2026, begun, with one of its two steps done.
  const recurrence = {
    id: "r1", freq: "weekly", interval: 1, anchorMode: "due",
    anchorDate: new Date(2026, 11, 7), completedCount: 3,
  }
  const task = {
    id: "t1", status: "in-progress", dueDate: new Date(2026, 11, 28), startDate: new Date(2026, 11, 27), completedAt: null,
    // At nine, and put off for ten minutes.
    reminders: [{
      id: "m1", triggerAt: new Date(2026, 11, 28, 9, 10), dispatchedAt: new Date(2026, 11, 28, 9, 11),
      snoozedFrom: new Date(2026, 11, 28, 9),
    }],
    recurrence,
  }
  const step = { id: "s1", completedAt: new Date(2026, 11, 26, 8) }
  const rolled = { ...task, status: "todo", dueDate: new Date(2027, 0, 4), recurrence: { ...recurrence, completedCount: 4 } }

  /** Finish it, and hand back what the page keeps for Undo, as it comes off the wire. */
  const finish = async () => {
    prisma.task.findFirst.mockResolvedValueOnce(task).mockResolvedValueOnce({ ...rolled, tags: [] })
    prisma.task.findMany.mockResolvedValueOnce([step])
    const { before } = await completeTask("u1", "t1")
    jest.clearAllMocks()
    return before
  }

  it("has the reminder of the next one ring at nine again", async () => {
    prisma.reminder = { update: jest.fn() }
    prisma.task.findFirst.mockResolvedValueOnce(task).mockResolvedValueOnce({ ...rolled, tags: [] })
    prisma.task.findMany.mockResolvedValueOnce([step])
    await completeTask("u1", "t1")
    expect(prisma.reminder.update).toHaveBeenCalledWith({
      where: { id: "m1" }, data: { triggerAt: new Date(2027, 0, 4, 9), dispatchedAt: null, snoozedFrom: null },
    })
  })

  it("puts back the date, the count, the steps and the reminders", async () => {
    prisma.reminder = { update: jest.fn(), updateMany: jest.fn() }
    const before = await finish()
    prisma.task.findFirst.mockResolvedValueOnce(rolled)

    await undoCompleteTask("u1", "t1", before)
    expect(prisma.task.findFirst.mock.calls[0][0].where).toEqual({ id: "t1", userId: "u1" })
    expect(prisma.task.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { dueDate: task.dueDate, startDate: task.startDate, status: "in-progress" },
    })
    expect(prisma.recurrenceRule.update).toHaveBeenCalledWith({ where: { id: "r1" }, data: { completedCount: 3 } })
    expect(prisma.task.updateMany.mock.calls).toEqual([
      [{ where: { id: "s1", parentTaskId: "t1", userId: "u1" }, data: { status: "completed", completedAt: step.completedAt } }],
    ])
    expect(prisma.reminder.updateMany.mock.calls).toEqual([
      [{ where: { id: "m1", taskId: "t1" }, data: { ...task.reminders[0], id: undefined } }],
    ])
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["was finished again", { ...rolled, dueDate: new Date(2027, 0, 11), recurrence: { ...recurrence, completedCount: 5 } }],
    ["was given another date", { ...rolled, dueDate: new Date(2027, 0, 5) }],
    ["was made to repeat another way", { ...rolled, recurrence: { ...recurrence, freq: "daily", completedCount: 0 } }],
    ["does not repeat any more", { ...rolled, recurrence: null }],
  ])("refuses when it %s in the meantime", async (_, now) => {
    prisma.reminder = { update: jest.fn(), updateMany: jest.fn() }
    const before = await finish()
    prisma.task.findFirst.mockResolvedValueOnce(now)
    await expect(undoCompleteTask("u1", "t1", before)).rejects.toMatchObject({ status: 409 })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("goes back, and not on", async () => {
    prisma.reminder = { update: jest.fn(), updateMany: jest.fn() }
    const before = await finish()
    for (const completedCount of [before.rolledTo.completedCount, 2_000_000_000]) {
      await expect(undoCompleteTask("u1", "t1", { ...before, completedCount })).rejects.toThrow(ZodError)
    }
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("refuses a task of somebody else", async () => {
    prisma.reminder = { update: jest.fn(), updateMany: jest.fn() }
    const before = await finish()
    prisma.task.findFirst.mockResolvedValueOnce(null)
    await expect(undoCompleteTask("u2", "t1", before)).rejects.toMatchObject({ status: 404 })
  })
})

describe("taskService.tasksForToday", () => {
  // A quarter past midnight on the 28th in Jakarta. The server is in UTC, on the 27th.
  const ahead = 7 * 60 * 60_000
  const clock = {
    now: new Date(2026, 11, 28, 0, 15),
    at: (moment: Date) => new Date(moment.getTime() + ahead),
    momentOf: (shown: Date) => new Date(shown.getTime() - ahead),
  }

  it("asks for what is due and what was done by the clock of the user, with the steps", async () => {
    prisma.task.findMany.mockResolvedValue([])
    await tasksForToday("u1", clock)

    const wanted = {
      OR: [
        // Tomorrow's as well: the page may be left open, and wake up without a connection.
        { status: { in: ["todo", "in-progress"] }, dueDate: { lt: new Date(2026, 11, 30) } },
        { status: "completed", completedAt: { gte: new Date(2026, 11, 27, 17) } },
      ],
    }
    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({
      userId: "u1",
      OR: [{ parentTaskId: null, ...wanted }, { parentTask: wanted }],
    })
  })

  it("has their tags and the time spent on them", async () => {
    prisma.task.findMany.mockResolvedValue([{ id: "t1", tags: [{ tag: { id: "g1", name: "work" } }] }])
    prisma.focusSession.findMany.mockResolvedValue([
      { taskId: "t1", startTime: new Date(2026, 11, 27, 9), endTime: new Date(2026, 11, 27, 9, 25) },
    ])
    expect(await tasksForToday("u1", clock)).toEqual([
      { id: "t1", tags: [{ id: "g1", name: "work" }], actualMin: 25 },
    ])
  })
})

describe("how a task repeats, on its way in and out", () => {
  it("can be said in full, and comes back with days that are days", async () => {
    prisma.recurrenceRule.create.mockResolvedValue({ id: "r1" })
    prisma.task.create.mockResolvedValue({
      id: "t1", tags: [], recurrence: { freq: "weekly", interval: 2, byWeekday: [2], until: new Date(2027, 2, 1), anchorDate: new Date(2026, 11, 29) },
    })
    const task = await createTask("u1", {
      title: "Bins", dueDate: "2026-12-29", recurrence: { freq: "weekly", interval: 2, byWeekday: [2], until: "2027-03-01" },
    })
    expect(prisma.recurrenceRule.create.mock.calls[0][0].data).toMatchObject({
      interval: 2, byWeekday: [2], until: new Date(2027, 2, 1), anchorDate: new Date(2026, 11, 29), userId: "u1",
    })
    expect(prisma.task.create.mock.calls[0][0].data.recurrenceId).toBe("r1")
    // Not an instant, which is the day before in New York.
    expect(task.recurrence).toMatchObject({ freq: "weekly", interval: 2, until: "2027-03-01", anchorDate: "2026-12-29" })
  })
})

describe("putOff", () => {
  const day = (n: number) => new Date(2026, 11, n)
  const move = (from: Date | null, to: Date | null, given = {}) =>
    putOff({ dueDate: from, recurrenceId: null, postponed: 2, ...given }, to, day(28))
  it.each([
    ["a late one that gets another day", move(day(25), day(28)), { postponed: { increment: 1 } }],
    ["one of today that is for tomorrow now", move(day(28), day(29)), { postponed: { increment: 1 } }],
    ["taking that back", move(day(29), day(28)), { postponed: { decrement: 1 } }],
    ["planning ahead", move(day(29), day(31)), {}],
    ["one that has no date any more", move(day(25), null), {}],
    ["one that gets its first", move(null, day(28)), {}],
    ["one of a series", move(day(25), day(28), { recurrenceId: "r1" }), {}],
    ["bringing one forward that was never put off", move(day(29), day(28), { postponed: 0 }), {}],
    ["the same day", move(day(28), day(28)), {}],
  ])("%s", (_, written, wanted) => expect(written).toEqual(wanted))
})

it("gives the phone a day that it can read, also in a year that was mistyped", async () => {
  prisma.task.findFirst.mockResolvedValue({ id: "t1", dueDate: new Date(202, 11, 28), startDate: new Date(2026, 0, 5) })
  expect(await getTaskById("u1", "t1")).toMatchObject({ dueDate: "0202-12-28", startDate: "2026-01-05" })
})

describe("planning", () => {
  // Nine in the morning on the 28th in Jakarta.
  const ahead = 7 * 60 * 60_000
  const clock = {
    now: new Date(2026, 11, 28, 9),
    at: (moment: Date) => new Date(moment.getTime() + ahead),
    momentOf: (shown: Date) => new Date(shown.getTime() - ahead),
  }

  it("is about what is still to be done, without the steps, and when that comes round again", async () => {
    const dueDate = new Date(2026, 11, 28)
    prisma.task.findMany.mockResolvedValue([
      { id: "t1", dueDate, recurrence: { freq: "weekly", anchorDate: dueDate } },
      { id: "t2", dueDate, recurrence: null },
      { id: "t3", dueDate: null, recurrence: null },
    ])
    const tasks = await tasksToPlan("u1", clock)
    expect(tasks.map((t) => t.later)).toEqual([["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"], undefined, undefined])
    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({
      userId: "u1", parentTaskId: null, status: { in: ["todo", "in-progress"] },
    })
  })

  it("has one that is late come round after today, as often as it still has to", async () => {
    const dueDate = new Date(2026, 11, 20)
    prisma.task.findMany.mockResolvedValue([
      { id: "t1", dueDate, recurrence: { freq: "daily", anchorDate: dueDate, count: 5, completedCount: 2 } },
    ])
    expect((await tasksToPlan("u1", clock))[0].later).toEqual(["2026-12-29", "2026-12-30"])
  })

  // What is finished before four at night counts for the day that is just over. The plan
  // went by the calendar, and was a day off until then.
  it.each([
    ["three days after it was done", { freq: "daily", interval: 3, anchorMode: "completion" }],
    ["a week after it was done", { freq: "weekly", anchorMode: "completion" }],
    ["every day", { freq: "daily", anchorDate: new Date(2026, 11, 25) }],
    ["every other day", { freq: "daily", interval: 2, anchorDate: new Date(2026, 11, 25) }],
  ])("says when finishing it now brings one back that is late, at any hour: %s", async (_, recurrence) => {
    for (const hour of [0, 3, 4, 23]) {
      const now = new Date(2026, 11, 28, hour, 30)
      jest.useFakeTimers({ now })
      const task = { id: "t1", dueDate: new Date(2026, 11, 25), recurrence: { id: "r1", completedCount: 0, ...recurrence }, reminders: [] }
      prisma.task.findMany.mockResolvedValue([task])
      const [{ later }] = await tasksToPlan("u1", { now, at: (d) => d, momentOf: (d) => d })

      prisma.task.findFirst.mockResolvedValue(task)
      prisma.task.findMany.mockResolvedValue([])
      prisma.task.update.mockClear()
      await completeTask("u1", "t1")
      jest.useRealTimers()

      expect([hour, later![0]]).toEqual([hour, localDayKey(prisma.task.update.mock.calls[0][0].data.dueDate)])
    }
  })

  it("counts what was done today: focus, and the estimate of what was finished without it", async () => {
    prisma.focusSession.findMany.mockResolvedValue([
      { startTime: new Date("2026-12-28T01:00:00Z"), endTime: new Date("2026-12-28T01:25:00Z") },
    ])
    prisma.task.findMany.mockResolvedValue([{ timeEstimateMin: 30 }, { timeEstimateMin: 15 }])
    expect(await doneToday("u1", clock)).toBe(70)
    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({
      userId: "u1",
      status: "completed",
      completedAt: { gte: new Date(2026, 11, 27, 17) },
      timeEstimateMin: { not: null },
      sessions: { none: { status: "completed" } }, // that time is in the focus already
    })
  })
})

describe("taskService.moveTasks", () => {
  const rent = {
    id: "rent", dueDate: new Date(2026, 11, 25), startDate: null,
    reminders: [
      { id: "morning", triggerAt: new Date(2026, 11, 25, 9) },
      { id: "evening", triggerAt: new Date(2026, 11, 25, 18) },
    ],
  }
  const trip = { id: "trip", dueDate: new Date(2026, 11, 26), startDate: new Date(2026, 11, 24), reminders: [] }

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 14), doNotFake: ["nextTick", "setImmediate"] })
    prisma.reminder = { update: jest.fn() }
  })
  afterEach(() => jest.useRealTimers())

  it("takes the start and the reminders along, and rings none whose time has passed", async () => {
    prisma.task.findMany.mockResolvedValue([rent, trip])
    await moveTasks("u1", [{ id: "rent", to: "2026-12-28" }, { id: "trip", to: "2026-12-29" }])

    expect(prisma.task.findMany.mock.calls[0][0].where).toEqual({ id: { in: ["rent", "trip"] }, userId: "u1" })
    expect(prisma.task.update.mock.calls.map(([arg]: any) => arg)).toEqual([
      { where: { id: "rent" }, data: { dueDate: new Date(2026, 11, 28), startDate: null, postponed: { increment: 1 } } },
      { where: { id: "trip" }, data: { dueDate: new Date(2026, 11, 29), startDate: new Date(2026, 11, 27), postponed: { increment: 1 } } },
    ])
    expect(prisma.reminder.update.mock.calls.map(([arg]: any) => arg)).toEqual([
      { where: { id: "morning" }, data: { triggerAt: new Date(2026, 11, 28, 9), snoozedFrom: null, dispatchedAt: new Date(2026, 11, 28, 14) } },
      { where: { id: "evening" }, data: { triggerAt: new Date(2026, 11, 28, 18), snoozedFrom: null, dispatchedAt: null } },
    ])
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
  })

  it("moves one of a series, and not the series", async () => {
    prisma.task.findMany.mockResolvedValue([{ ...rent, recurrenceId: "r1" }])
    await moveTasks("u1", [{ id: "rent", to: "2026-12-28" }])
    expect(prisma.recurrenceRule.update).not.toHaveBeenCalled()
  })

  it("can take the date away, and leaves the rest alone then", async () => {
    prisma.task.findMany.mockResolvedValue([rent])
    await moveTasks("u1", [{ id: "rent", to: null }])
    expect(prisma.task.update).toHaveBeenCalledWith({ where: { id: "rent" }, data: { dueDate: null, startDate: null } })
    expect(prisma.reminder.update).not.toHaveBeenCalled()
  })

  it.each([
    ["one is not theirs", [{ id: "rent", to: "2026-12-28" }, { id: "foreign", to: "2026-12-28" }], 404],
    ["there is no such day", [{ id: "rent", to: "2026-02-30" }], 400],
  ])("moves none when %s", async (_, moves, status) => {
    prisma.task.findMany.mockResolvedValue([rent])
    await expect(moveTasks("u1", moves)).rejects.toMatchObject({ status })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })
})

describe("taskService.reorderTask", () => {
  it("syncs completedAt when moving into a terminal column", async () => {
    prisma.task.findFirst.mockResolvedValue({ id: "t1", completedAt: null })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })

    await reorderTask("u1", { id: "t1", newStatus: "completed", newOrder: 5 })
    const updateArg = prisma.task.update.mock.lastCall[0].data
    expect(updateArg.completedAt).toBeInstanceOf(Date)
    expect(updateArg.order).toBe(5)
  })

  it("rolls a repeating task forward instead of ending its series", async () => {
    const recurrence = { id: "r1", freq: "weekly", interval: 1, anchorMode: "due", completedCount: 0 }
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", status: "todo", dueDate: new Date(2026, 6, 15), completedAt: null, recurrence, tags: [],
    })

    await reorderTask("u1", { id: "t1", newStatus: "completed", newOrder: 5 })
    expect(prisma.task.update.mock.calls.map(([arg]: any) => arg.data)).toEqual([
      { dueDate: new Date(2026, 6, 22), startDate: undefined, status: "todo", completedAt: null },
    ])
  })

  it("only moves one that is finished already", async () => {
    const recurrence = { id: "r1", freq: "weekly", interval: 1, anchorMode: "due", completedCount: 0 }
    const completedAt = new Date(2026, 6, 1)
    prisma.task.findFirst.mockResolvedValue({ id: "t1", status: "completed", completedAt, recurrence })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })

    await reorderTask("u1", { id: "t1", newStatus: "completed", newOrder: 5 })
    expect(prisma.task.update.mock.calls.map(([arg]: any) => arg.data)).toEqual([
      { status: "completed", order: 5, completedAt },
    ])
  })

  it("clears completedAt when moving back to a non-terminal column", async () => {
    prisma.task.findFirst.mockResolvedValue({ id: "t1", completedAt: new Date() })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })

    await reorderTask("u1", { id: "t1", newStatus: "todo", newOrder: 1 })
    expect(prisma.task.update.mock.calls[0][0].data.completedAt).toBeNull()
  })
})

describe("more than a task can have", () => {
  const days = Array.from({ length: 21 }, (_, i) => new Date(Date.UTC(2026, 6, 1 + i)).toISOString())
  const tags = Array.from({ length: 50 }, (_, i) => `tag ${i}`)

  it.each([
    ["reminders", { reminders: days }, "A task can have at most 20 reminders."],
    ["tags", { tags: [...tags, "one more"] }, "A task can have at most 50 tags."],
    ["letters in a tag", { tags: ["work", "x".repeat(51)] }, "A tag can have at most 50 characters."],
  ])("is refused, not left out: %s", async (_, given, message) => {
    prisma.task.findFirst.mockResolvedValue({ id: "t1", reminders: [] })
    await expect(createTask("u1", { title: "T", ...given })).rejects.toMatchObject({ status: 400, message })
    await expect(updateTask("u1", "t1", given)).rejects.toMatchObject({ status: 400, message })
    expect(prisma.task.create).not.toHaveBeenCalled()
    expect(prisma.task.update).not.toHaveBeenCalled()
  })

  it("does not count a tag twice, nor the space around it", async () => {
    prisma.task.create.mockResolvedValue({ id: "t1", tags: [] })
    const long = "x".repeat(50)
    await createTask("u1", { title: "T", tags: [...tags.slice(1), "tag 1", " ", `  ${long} `] })
    const saved = prisma.task.create.mock.calls[0][0].data.tags.create
    expect(saved).toHaveLength(50)
    expect(saved[49].tag.connectOrCreate.create).toEqual({ name: long, userId: "u1" })
  })
})

// Two devices that do this at once are tried against a real database, in e2e/phone-api.spec.ts.
describe("new tags", () => {
  const given = { tags: ["work", "garden", " work "] }
  const made = ["work", "garden"].map((name) => [{ data: { name, userId: "u1" }, skipDuplicates: true }])
  beforeEach(() => prisma.task.findFirst.mockResolvedValue({ id: "t1", reminders: [] }))

  it.each([
    ["new", "create", () => createTask("u1", { title: "T", ...given })],
    ["changed", "update", () => updateTask("u1", "t1", given)],
  ])("are made one by one, before a %s task is saved", async (_, write, save) => {
    prisma.task[write].mockResolvedValue({ id: "t1", tags: [] })
    await save()
    expect(prisma.tag.createMany.mock.calls).toEqual(made)
    const [last, saved] = [prisma.tag.createMany, prisma.task[write]].map((fn) => fn.mock.invocationCallOrder.at(-1))
    expect(last).toBeLessThan(saved)
  })

  it("are not made for a task that is refused", async () => {
    const reminders = Array.from({ length: 21 }, (_, i) => new Date(Date.UTC(2026, 6, 1 + i)).toISOString())
    await expect(createTask("u1", { title: "T", ...given, reminders })).rejects.toMatchObject({ status: 400 })
    await expect(updateTask("u1", "t1", { ...given, reminders })).rejects.toMatchObject({ status: 400 })
    expect(prisma.tag.createMany).not.toHaveBeenCalled()
  })

  it("are not looked for when a task has none", async () => {
    prisma.task.create.mockResolvedValue({ id: "t1", tags: [] })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })
    await createTask("u1", { title: "T" })
    await updateTask("u1", "t1", { title: "T" })
    await updateTask("u1", "t1", { tags: [] })
    expect(prisma.tag.createMany).not.toHaveBeenCalled()
  })
})

describe("taskService.updateTask", () => {
  it("stamps completedAt on a status→completed edit and preserves an existing one", async () => {
    // updateTask reads the existing task once, then returns the update() result.
    prisma.task.findFirst.mockResolvedValue({
      id: "t1",
      completedAt: null,
      dueDate: null,
      startDate: null,
      recurrenceId: null,
      reminders: [],
      recurrence: null,
    })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })

    await updateTask("u1", "t1", { status: "completed" })
    const updateArg = prisma.task.update.mock.calls[0][0].data
    expect(updateArg.status).toBe("completed")
    expect(updateArg.completedAt).toBeInstanceOf(Date)
  })

  it.each([
    ["reminders", { reminders: [] }],
    ["labels", { tags: ["home"] }],
    ["its rule", { recurrence: null }],
  ])("counts as changed when only %s change, which are rows of their own", async (_, data) => {
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", dueDate: null, startDate: null, recurrence: null, reminders: [{ id: "r1", triggerAt: new Date(2026, 3, 30, 9), snoozedFrom: null }],
    })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })
    await updateTask("u1", "t1", data)
    expect(prisma.task.update.mock.calls[0][0].data.updatedAt).toBeInstanceOf(Date)
  })

  describe("a repeating task", () => {
    beforeEach(() => {
      prisma.task.findFirst.mockResolvedValue({
        id: "t1", dueDate: new Date(2026, 3, 30), recurrenceId: "r1", recurrence: { id: "r1", freq: "monthly" },
      })
      prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })
    })

    it("repeats from its new date when only that is changed", async () => {
      await updateTask("u1", "t1", { dueDate: "2026-04-15" })
      expect(prisma.recurrenceRule.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: expect.objectContaining({ freq: "monthly", anchorDate: new Date(2026, 3, 15), completedCount: 0 }),
      })
    })

    it.each([
      ["saved as it was", { dueDate: "2026-04-30", recurrence: "monthly" }],
      ["given another title", { title: "Pay the rent" }],
      ["given a date that is none", { dueDate: "soon" }],
    ])("keeps its schedule when it is %s", async (_, data) => {
      await updateTask("u1", "t1", data)
      expect(prisma.recurrenceRule.update).not.toHaveBeenCalled()
      expect(prisma.recurrenceRule.delete).not.toHaveBeenCalled()
    })

    it("counts anew from its date when it is to repeat more often", async () => {
      await updateTask("u1", "t1", { recurrence: "weekly" })
      expect(prisma.recurrenceRule.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: expect.objectContaining({ freq: "weekly", anchorDate: new Date(2026, 3, 30), completedCount: 0 }),
      })
    })

    it("keeps a rule this version does not know, unless told to stop", async () => {
      prisma.task.findFirst.mockResolvedValue({ id: "t1", recurrenceId: "r1", recurrence: { freq: "lunar" } })
      await updateTask("u1", "t1", { title: "Pay the rent" })
      expect(prisma.recurrenceRule.delete).not.toHaveBeenCalled()

      await updateTask("u1", "t1", { recurrence: null })
      expect(prisma.recurrenceRule.delete).toHaveBeenCalledWith({ where: { id: "r1" } })
    })
  })

  it("takes the reminders along to another day, unless it is told what they are", async () => {
    jest.useFakeTimers({ now: new Date("2027-01-04T12:00:00Z") })
    const reminder = (id: string, triggerAt: string, snoozedFrom: string | null = null) => ({
      id, triggerAt: new Date(triggerAt), snoozedFrom: snoozedFrom && new Date(snoozedFrom),
    })
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", dueDate: new Date(2027, 0, 10), startDate: null,
      reminders: [reminder("a", "2027-01-10T09:00:00Z"), reminder("b", "2027-01-10T15:10:00Z", "2027-01-10T15:00:00Z")],
    })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })
    const written = async (data: object) => {
      prisma.task.update.mockClear()
      await updateTask("u1", "t1", data)
      return prisma.task.update.mock.calls[0][0].data.reminders
    }
    const now = new Date()
    expect(await written({ dueDate: "2027-01-04" })).toEqual({
      update: [
        // That hour is over today: it does not ring at once for it.
        { where: { id: "a" }, data: { triggerAt: new Date("2027-01-04T09:00:00Z"), snoozedFrom: null, dispatchedAt: now } },
        { where: { id: "b" }, data: { triggerAt: new Date("2027-01-04T15:00:00Z"), snoozedFrom: null, dispatchedAt: null } },
      ],
    })
    expect(await written({ title: "x" })).toBeUndefined()
    expect(await written({ dueDate: "" })).toBeUndefined()
    expect(await written({ dueDate: "2027-01-04", reminders: ["2027-01-10T09:00:00Z", "2027-01-10T15:10:00Z"] })).toBeUndefined()
    // A form that has moved them already, one that was put off by either of its times. They
    // are the same ones, so nothing is made anew: that would ring, or stay put off for good.
    for (const b of ["2027-01-04T15:00:00Z", "2027-01-04T15:10:00Z"]) {
      expect(await written({ dueDate: "2027-01-04", reminders: ["2027-01-04T09:00:00Z", b, "2027-01-04T20:00:00Z"] })).toEqual({
        update: [
          { where: { id: "a" }, data: { triggerAt: new Date("2027-01-04T09:00:00Z"), snoozedFrom: null, dispatchedAt: now } },
          { where: { id: "b" }, data: { triggerAt: new Date("2027-01-04T15:00:00Z"), snoozedFrom: null, dispatchedAt: null } },
        ],
        create: [{ triggerAt: new Date("2027-01-04T20:00:00Z"), userId: "u1" }],
      })
    }
    expect(await written({ reminders: ["2027-01-10T15:10:00Z"] })).toEqual({ deleteMany: { id: { in: ["a"] } } })
    jest.useRealTimers()
  })

  it("does not hide a task past its date: it starts then at the latest", async () => {
    prisma.task.findFirst.mockResolvedValue({ id: "t1", dueDate: new Date(2027, 0, 20), startDate: new Date(2027, 0, 10) })
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })
    const written = async (data: object) => {
      prisma.task.update.mockClear()
      await updateTask("u1", "t1", data)
      return prisma.task.update.mock.calls[0][0].data
    }
    expect(await written({ dueDate: "2027-01-05" })).toMatchObject({ dueDate: new Date(2027, 0, 5), startDate: new Date(2027, 0, 5) })
    expect(await written({ startDate: "2027-01-25" })).toMatchObject({ startDate: new Date(2027, 0, 20) })
    expect(await written({ dueDate: "2027-01-15" })).not.toHaveProperty("startDate")
    expect(await written({ title: "x" })).not.toHaveProperty("startDate")
  })

  it("404s a task the user doesn't own", async () => {
    prisma.task.findFirst.mockResolvedValue(null)
    await expect(updateTask("u1", "t1", { title: "x" })).rejects.toMatchObject({ status: 404 })
  })
})

describe("expectedUpdatedAt — the precondition for a QUEUED edit", () => {
  // Online, the gap between reading a task and saving it is about a second and
  // last-wins is invisible. A PATCH queued on a plane can sit for 14 days and
  // then silently overwrite whatever was done from the web in between.
  const seen = new Date("2026-08-05T10:00:00.000Z")

  const existing = (updatedAt: Date) => ({
    id: "t1",
    userId: "u1",
    status: "todo",
    completedAt: null,
    updatedAt,
    reminders: [],
    recurrence: null,
  })

  it("409s when the row moved on after the edit was made", async () => {
    prisma.task.findFirst.mockResolvedValue(
      existing(new Date("2026-08-05T11:00:00.000Z")),
    )

    await expect(
      updateTask("u1", "t1", {
        title: "from the plane",
        expectedUpdatedAt: seen.toISOString(),
      }),
    ).rejects.toMatchObject({ status: 409 })

    expect(prisma.task.update).not.toHaveBeenCalled()
  })

  it("does NOT set Retry-After, because no retry can fix it", async () => {
    // The mobile queue reads a 409 WITH Retry-After as "the idempotency claim is
    // still pending, wait" and burns six attempts on it. Without the header it
    // goes straight to Unsent changes with the server's message, which is the
    // only useful outcome here.
    prisma.task.findFirst.mockResolvedValue(
      existing(new Date("2026-08-05T11:00:00.000Z")),
    )

    const err = await updateTask("u1", "t1", {
      title: "x",
      expectedUpdatedAt: seen.toISOString(),
    }).catch((e: unknown) => e)

    // The 409 is asserted too. Without it this passes against code that never
    // throws at all — `retryAfter` is undefined on a plain result object — and
    // would pin nothing.
    expect((err as { status?: number }).status).toBe(409)
    expect((err as { retryAfter?: number }).retryAfter).toBeUndefined()
  })

  it("lets the write through when nothing changed underneath", async () => {
    prisma.task.findFirst.mockResolvedValue(existing(seen))
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })

    await updateTask("u1", "t1", {
      title: "fine",
      expectedUpdatedAt: seen.toISOString(),
    })
    expect(prisma.task.update).toHaveBeenCalled()
  })

  it("is optional — omitting it keeps the old last-wins behaviour", async () => {
    prisma.task.findFirst.mockResolvedValue(
      existing(new Date("2026-08-05T11:00:00.000Z")),
    )
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })

    await updateTask("u1", "t1", { title: "no precondition" })
    expect(prisma.task.update).toHaveBeenCalled()
  })

  it("never reaches the database as a column", async () => {
    prisma.task.findFirst.mockResolvedValue(existing(seen))
    prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })

    await updateTask("u1", "t1", {
      title: "x",
      expectedUpdatedAt: seen.toISOString(),
    })
    const data = prisma.task.update.mock.calls[0][0].data as Record<string, unknown>
    expect(data.expectedUpdatedAt).toBeUndefined()
  })
})
