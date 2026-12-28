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
  deleteTask,
  completeTask,
  reorderTask,
  updateTask,
} from "@/lib/services/taskService"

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

describe("taskService.deleteTask", () => {
  it("404s a task the user doesn't own", async () => {
    prisma.task.findFirst.mockResolvedValue(null)
    await expect(deleteTask("u1", "t1")).rejects.toMatchObject({ status: 404 })
    expect(prisma.task.delete).not.toHaveBeenCalled()
  })

  it("deletes an owned task and cleans up its recurrence rule", async () => {
    // deleteTask now looks up the subtasks the cascade will remove, so each
    // gets its own tombstone — a client holds them as separate rows.
    prisma.task.findMany.mockResolvedValue([])
    prisma.task.findFirst.mockResolvedValue({ id: "t1", recurrenceId: "r1" })
    prisma.task.delete.mockResolvedValue({})
    const res = await deleteTask("u1", "t1")
    expect(res).toEqual({ success: true })
    expect(prisma.recurrenceRule.delete).toHaveBeenCalledWith({ where: { id: "r1" } })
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

  it("404s a task the user doesn't own", async () => {
    prisma.task.findFirst.mockResolvedValue(null)
    await expect(completeTask("u1", "t1")).rejects.toMatchObject({ status: 404 })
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
    const recurrence = { id: "r1", freq: "daily", interval: 1, anchorMode: "due", completedCount: 0 }
    prisma.task.findFirst.mockResolvedValue({
      id: "t1", status: "todo", dueDate: new Date(2026, 6, 15), completedAt: null, recurrence, tags: [],
    })

    await reorderTask("u1", { id: "t1", newStatus: "completed", newOrder: 5 })
    expect(prisma.task.update.mock.calls.map(([arg]: any) => arg.data)).toEqual([
      { dueDate: new Date(2026, 6, 16), startDate: undefined, status: "todo", completedAt: null },
    ])
  })

  it("only moves one that is finished already", async () => {
    const recurrence = { id: "r1", freq: "daily", interval: 1, anchorMode: "due", completedCount: 0 }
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

  describe("a repeating task", () => {
    beforeEach(() => {
      prisma.task.findFirst.mockResolvedValue({
        id: "t1", dueDate: new Date(2026, 3, 30), recurrenceId: "r1", recurrence: { freq: "monthly" },
      })
      prisma.task.update.mockResolvedValue({ id: "t1", tags: [] })
    })

    it("repeats from its new date when only that is changed", async () => {
      await updateTask("u1", "t1", { dueDate: "2026-04-15" })
      expect(prisma.recurrenceRule.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: { freq: "monthly", anchorDate: new Date(2026, 3, 15), completedCount: 0 },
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
        data: { freq: "weekly", anchorDate: new Date(2026, 3, 30), completedCount: 0 },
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
