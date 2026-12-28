/**
 * Deleting on the web, as seen by a phone.
 *
 * A phone learns that something is gone from the tombstone the delete leaves
 * behind (GET /api/v1/sync). These actions deleted the row and left none, so the
 * phone kept showing it until it happened to reload everything.
 */

jest.mock("@/lib/prisma", () => {
  const table = () => ({
    findFirst: jest.fn(),
    findMany: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
  })
  return {
    prisma: {
      task: table(),
      list: table(),
      tag: table(),
      habit: table(),
      goal: table(),
      savedFilter: table(),
      recurrenceRule: { deleteMany: jest.fn() },
      tombstone: { upsert: jest.fn() },
      $transaction: jest.fn(),
    },
  }
})
jest.mock("@/lib/auth", () => ({ auth: jest.fn() }))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))

import { deleteTask } from "@/app/actions/tasks"
import { deleteList } from "@/app/actions/lists"
import { deleteTag } from "@/app/actions/tags"
import { deleteHabit } from "@/app/actions/habits"
import { deleteGoal } from "@/app/actions/goals"
import { deleteSavedFilter } from "@/app/actions/savedFilters"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any

/** What a phone would be told is gone: "task t1". */
const reported = () =>
  db.tombstone.upsert.mock.calls.map(
    ([{ create }]: [{ create: { entityType: string; entityId: string } }]) =>
      `${create.entityType} ${create.entityId}`,
  )

beforeEach(() => {
  jest.resetAllMocks()
  ;(auth as jest.Mock).mockResolvedValue({ user: { id: "u1" } })
  // The task that is asked for, and no subtasks.
  db.task.findMany.mockImplementation(async ({ where }: any) => (where.id ? [{ id: where.id }] : []))
  db.trash = { create: jest.fn().mockResolvedValue({ id: "k1" }), deleteMany: jest.fn() }
  db.$transaction.mockImplementation((ops: unknown[]) => Promise.all(ops))
})

describe.each([
  ["task", deleteTask],
  ["list", deleteList],
  ["tag", deleteTag],
  ["habit", deleteHabit],
  ["goal", deleteGoal],
  ["savedFilter", deleteSavedFilter],
])("deleting a %s on the web", (entityType, remove) => {
  it("tells the phone it is gone", async () => {
    db[entityType].findFirst.mockResolvedValue({ id: "x1", userId: "u1" })

    expect(await remove("x1")).toMatchObject({ success: true })

    expect(reported()).toEqual([`${entityType} x1`])
    expect(db.tombstone.upsert.mock.calls[0][0].create.userId).toBe("u1")
  })

  it("tells it nothing when the delete failed", async () => {
    db[entityType].findFirst.mockResolvedValue({ id: "x1", userId: "u1" })
    db[entityType].delete.mockRejectedValue(new Error("connection lost: secret-host:5432"))

    // Our own words, not the database's.
    expect(await remove("x1")).toEqual({ error: expect.stringMatching(/^Failed to delete \w+$/) })

    expect(reported()).toEqual([])
  })
})

it("names the subtasks that went with a task, which a phone holds as rows of their own", async () => {
  db.task.findMany
    .mockResolvedValueOnce([{ id: "t1" }])
    .mockResolvedValueOnce([{ id: "s1" }, { id: "s2" }])

  await deleteTask("t1")

  expect(reported()).toEqual(["task t1", "task s1", "task s2"])
})
