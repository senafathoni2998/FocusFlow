/** @jest-environment node */
import { undecided } from "@/lib/services/reviewService"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

// Nine in the morning on the 28th in Jakarta.
const ahead = 7 * 60 * 60_000
const clock = {
  now: new Date(2026, 11, 28, 9),
  at: (moment: Date) => new Date(moment.getTime() + ahead),
  momentOf: (shown: Date) => new Date(shown.getTime() - ahead),
}
const row = (title: string, given: object) => ({
  id: title, title, status: "todo", priority: "none", dueDate: null, createdAt: new Date(2026, 11, 1), postponed: 0, ...given,
})

beforeEach(() => jest.resetAllMocks())

it("says why each needs one, and starts with what has waited the longest", async () => {
  prisma.task.findMany.mockResolvedValue([
    row("late", { dueDate: new Date(2026, 11, 19) }),
    row("old", { createdAt: new Date(2026, 9, 1) }),
    row("put off", { postponed: 4, dueDate: new Date(2026, 11, 27) }),
    row("both", { postponed: 3, dueDate: new Date(2026, 11, 7) }),
  ])
  const found = await undecided("u1", clock)
  expect(found.map((t) => [t.title, t.why])).toEqual([
    ["both", "Put off 3 times, late for 3 weeks"],
    ["put off", "Put off 4 times"],
    ["old", "Here for 2 months without a day"],
    ["late", "Late for 9 days"],
  ])
  expect(found[3]).toMatchObject({ id: "late", dueDate: "2026-12-19T00:00" })
})

it("asks for what is open, theirs, and not coming back by itself", async () => {
  prisma.task.findMany.mockResolvedValue([])
  await undecided("u1", clock)
  const { where } = prisma.task.findMany.mock.calls[0][0]
  expect(where).toMatchObject({
    userId: "u1", parentTaskId: null, recurrenceId: null, status: { in: ["todo", "in-progress"] },
  })
  expect(where.AND[1].OR).toEqual([
    // Not one that has a day to come: that was the decision.
    { postponed: { gte: 3 }, dueDate: { lt: new Date(2026, 11, 28) } },
    { dueDate: { lte: new Date(2026, 11, 21) } },
    { dueDate: null, createdAt: { lt: new Date(2026, 10, 27, 17) }, updatedAt: { lt: new Date(2026, 10, 27, 17) } },
  ])
  expect(where.AND[0]).toEqual({ OR: [{ startDate: null }, { startDate: { lte: new Date(2026, 11, 28) } }] })
})
