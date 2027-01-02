/** Taking back that a task was deleted. That the rows are the same again is in e2e/trash.spec.ts, on a real database. */

import { deleteTask } from "@/lib/services/taskService"
import { listTrash, moveToTrash, restoreTask } from "@/lib/services/trashService"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

const row = (id: string, given = {}) => ({
  id, title: id, userId: "u1", parentTaskId: null, listId: null, goalId: null, recurrenceId: null,
  updatedAt: "2026-12-01T00:00:00.000Z", recurrence: null, reminders: [], tags: [], sessions: [], ...given,
})

beforeEach(() => {
  jest.resetAllMocks()
  prisma.trash = {
    create: jest.fn().mockResolvedValue({ id: "k1" }), delete: jest.fn(), deleteMany: jest.fn(), findFirst: jest.fn(),
  }
  prisma.recurrenceRule = { create: jest.fn(), deleteMany: jest.fn() }
  prisma.tombstone = { deleteMany: jest.fn() }
  prisma.focusSession.updateMany = jest.fn()
  for (const model of ["list", "goal", "tag"]) prisma[model] = { findMany: jest.fn().mockResolvedValue([]) }
  prisma.$transaction = jest.fn((ops: unknown[]) => Promise.all(ops))
})

it("keeps a task with all that is under it, however deep, before it goes", async () => {
  prisma.task.findMany
    .mockResolvedValueOnce([row("t1", { recurrenceId: "r1" })])
    .mockResolvedValueOnce([row("s1", { parentTaskId: "t1" }), row("s2", { parentTaskId: "t1" })])
    .mockResolvedValueOnce([row("s3", { parentTaskId: "s1" })])
    .mockResolvedValueOnce([])
  expect(await moveToTrash("u1", "t1")).toEqual({ trashId: "k1", taskIds: ["t1", "s1", "s2", "s3"] })
  expect(prisma.trash.create.mock.calls[0][0].data.tasks.map((t: { id: string }) => t.id)).toEqual(["t1", "s1", "s2", "s3"])
  expect(prisma.recurrenceRule.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["r1"] } } })
  expect(prisma.$transaction).toHaveBeenCalledTimes(1) // no copy without a delete, nor the other way round
  for (const [asked] of prisma.task.findMany.mock.calls) expect(asked.where.userId).toBe("u1")
})

it("comes to an end with tasks that are under each other, of which there may be some", async () => {
  let asked = 0
  prisma.task.findMany.mockImplementation(async ({ where }: { where: { id?: string; parentTaskId?: { in: string[] } } }) => {
    if (++asked > 20) throw new Error("still looking")
    return where.id || where.parentTaskId!.in.includes("s1") ? [row("t1", { parentTaskId: "s1" })] : [row("s1", { parentTaskId: "t1" })]
  })
  expect(await moveToTrash("u1", "t1")).toEqual({ trashId: "k1", taskIds: ["t1", "s1"] })
  // Kept so that it can come back: the one it was under comes after it.
  const [first, second] = prisma.trash.create.mock.calls[0][0].data.tasks
  expect([first.parentTaskId, second.parentTaskId]).toEqual([null, "t1"])
})

it("finds nothing left to delete when another request was faster", async () => {
  prisma.task.findMany.mockImplementation(async ({ where }: { where: { id?: string } }) => (where.id ? [row("t1", {})] : []))
  prisma.$transaction.mockRejectedValueOnce(Object.assign(new Error("gone"), { code: "P2025" }))
  expect(await moveToTrash("u1", "t1")).toBeNull()
  prisma.$transaction.mockRejectedValueOnce(new Error("db down"))
  await expect(moveToTrash("u1", "t1")).rejects.toThrow("db down")
})

it("answers a deletion that is asked for again as it did the first time", async () => {
  prisma.task.findMany.mockResolvedValue([])
  prisma.trash.findFirst.mockResolvedValue({ id: "k1" })
  expect(await deleteTask("u1", "t1")).toEqual({ success: true, trashId: "k1" })
  expect(prisma.trash.findFirst.mock.calls[0][0].where).toMatchObject({ userId: "u1", tasks: { path: ["0", "id"], equals: "t1" } })
  prisma.trash.findFirst.mockResolvedValue(null)
  await expect(deleteTask("u1", "t1")).rejects.toThrow("Task not found")
})

it("keeps nothing of a task of somebody else, nor deletes it", async () => {
  prisma.task.findMany.mockResolvedValue([])
  expect(await moveToTrash("u2", "t1")).toBeNull()
  expect(prisma.$transaction).not.toHaveBeenCalled()
})

describe("taking it back", () => {
  const kept = (...tasks: unknown[]) => prisma.trash.findFirst.mockResolvedValue({ id: "k1", tasks })

  it("is refused for what somebody else deleted, or what is too long ago", async () => {
    prisma.trash.findFirst.mockResolvedValue(null)
    await expect(restoreTask("u2", "k1")).rejects.toMatchObject({ status: 404 })
    expect(prisma.trash.findFirst).toHaveBeenCalledWith({ where: { id: "k1", userId: "u2" } })
  })

  it("makes the rows again, without what is gone since", async () => {
    kept(
      row("t1", {
        listId: "gone", goalId: "g1", tags: [{ tagId: "work" }, { tagId: "gone" }],
        reminders: [{ id: "m1", taskId: "t1", triggerAt: "2026-12-28T09:00:00.000Z" }], sessions: [{ id: "f1" }],
      }),
      row("s1", { parentTaskId: "t1" }),
    )
    prisma.goal.findMany.mockResolvedValue([{ id: "g1" }])
    prisma.tag.findMany.mockResolvedValue([{ id: "work" }])
    expect(await restoreTask("u1", "k1")).toEqual({ success: true, taskId: "t1" })

    const [first, second] = prisma.task.create.mock.calls.map(([arg]: any) => arg.data)
    expect(first).toMatchObject({
      id: "t1", listId: null, goalId: "g1", updatedAt: undefined, tags: { create: [{ tagId: "work" }] },
      reminders: { create: [{ id: "m1", triggerAt: "2026-12-28T09:00:00.000Z" }] },
    })
    expect(second).toMatchObject({ id: "s1", parentTaskId: "t1" })
    expect(prisma.focusSession.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["f1"] }, userId: "u1", taskId: null }, data: { taskId: "t1" },
    })
    // Or the phone would delete it again.
    expect(prisma.tombstone.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", entityType: "task", entityId: { in: ["t1", "s1"] } },
    })
    expect(prisma.trash.delete).toHaveBeenCalled()
  })

  it("says so when a step has no task to go back to", async () => {
    kept(row("s1", { parentTaskId: "t1" }))
    prisma.task.findFirst.mockResolvedValue(null)
    await expect(restoreTask("u1", "k1")).rejects.toMatchObject({ status: 409 })
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })
})

it("lists what can still be brought back, with its steps counted", async () => {
  jest.useFakeTimers({ now: new Date("2026-12-28T00:00:00Z") })
  const deletedAt = new Date("2026-12-27T00:00:00Z")
  prisma.trash.findMany = jest.fn().mockResolvedValue([{ id: "k1", deletedAt, tasks: [row("Rent"), row("Transfer"), row("Receipt")] }])
  expect(await listTrash("u1")).toEqual([{ id: "k1", title: "Rent", steps: 2, deletedAt }])
  expect(prisma.trash.findMany.mock.calls[0][0].where).toEqual({ userId: "u1", deletedAt: { gte: new Date("2026-11-28T00:00:00Z") } })
  jest.useRealTimers()
})
