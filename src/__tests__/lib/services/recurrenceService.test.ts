/** @jest-environment node */
import { recurrenceSchema, writeRule } from "@/lib/services/recurrenceService"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient
const D = (month: number, day: number) => new Date(2026, month - 1, day)

const rule = {
  id: "r1", userId: "u1", freq: "weekly", interval: 2, byWeekday: [2, 4], anchorMode: "due", anchorDate: D(12, 1),
  until: null, count: 10, completedCount: 4, createdAt: D(12, 1), updatedAt: D(12, 1),
}
const task = { recurrence: rule, dueDate: D(12, 29), startDate: null }
/** As the form sends it, unchanged. */
const same = { freq: "weekly", interval: 2, byWeekday: [2, 4], anchorMode: "due", until: null, times: 6 }
const write = (input: unknown, date = task.dueDate, on: Parameters<typeof writeRule>[1] = task) =>
  writeRule("u1", on, recurrenceSchema.parse(input), date)
const written = () => prisma.recurrenceRule.update.mock.calls[0]?.[0].data

beforeEach(() => {
  jest.resetAllMocks()
  prisma.recurrenceRule = { create: jest.fn().mockResolvedValue({ id: "new" }), update: jest.fn() }
})

describe("a task that did not repeat", () => {
  const once = { recurrence: null, dueDate: D(12, 29), startDate: null }

  it("gets a rule, from its date on", async () => {
    expect(await write({ ...same, until: "2027-03-01" }, D(12, 29), once)).toBe("new")
    expect(prisma.recurrenceRule.create.mock.calls[0][0].data).toEqual({
      userId: "u1", freq: "weekly", interval: 2, byWeekday: [2, 4], anchorMode: "due",
      until: new Date(2027, 2, 1), count: 6, anchorDate: D(12, 29), completedCount: 0,
    })
  })

  it("can be told no more than how often", async () => {
    await write("monthly", D(12, 29), once)
    expect(prisma.recurrenceRule.create.mock.calls[0][0].data).toMatchObject({
      freq: "monthly", interval: 1, byWeekday: [], anchorMode: "due", until: null, count: null,
    })
  })

  it("goes on not repeating when nothing is said", async () => {
    expect(await write(undefined, D(12, 30), once)).toBeUndefined()
    expect(await write(null, D(12, 30), once)).toBeUndefined()
    expect(prisma.recurrenceRule.create).not.toHaveBeenCalled()
  })
})

describe("a task that repeats", () => {
  it.each([["nothing", undefined], ["what it is already", same], ["how often, as the phone says it", "weekly"]])(
    "stays as it is when told %s",
    async (_, input) => {
      expect(await write(input)).toBeUndefined()
      expect(prisma.recurrenceRule.update).not.toHaveBeenCalled()
    },
  )

  it("starts anew from another date, with what is left of its times", async () => {
    await write(undefined, D(12, 30))
    expect(written()).toEqual({
      freq: "weekly", interval: 2, byWeekday: [2, 4], anchorMode: "due", until: null,
      anchorDate: D(12, 30), completedCount: 0, count: 6,
    })
  })

  it("starts anew on another schedule", async () => {
    await write({ ...same, interval: 1 })
    expect(written()).toMatchObject({ interval: 1, anchorDate: D(12, 29), completedCount: 0, count: 6 })
  })

  it("loses its days when it is only told another frequency", async () => {
    await write("monthly")
    expect(written()).toMatchObject({ freq: "monthly", interval: 1, byWeekday: [], count: null })
  })

  it("keeps its place when only its end is changed: a 31st would else become a 28th", async () => {
    await write({ ...same, times: 3, until: "2027-06-30" })
    expect(written()).toEqual({ until: new Date(2027, 5, 30), count: 7 })
    prisma.recurrenceRule.update.mockClear()
    await write({ ...same, times: null })
    expect(written()).toEqual({ until: null, count: null })
  })

  it("does not mind the order of the days", async () => {
    await write({ ...same, byWeekday: [4, 2] })
    expect(prisma.recurrenceRule.update).not.toHaveBeenCalled()
  })

  it("stops", async () => {
    expect(await write(null)).toBeNull()
  })
})

describe("what a rule can be", () => {
  it.each([
    { freq: "hourly" }, { freq: "daily", interval: 0 }, { freq: "daily", interval: 100 }, { freq: "weekly", byWeekday: [7] },
    { freq: "daily", times: 0 }, { freq: "daily", until: "soon" }, { freq: "daily", until: "2026-02-31" }, "hourly", 5,
  ])("not %j", (input) => expect(recurrenceSchema.safeParse(input).success).toBe(false))

  it("days are of a week, and each is there once", () => {
    expect(recurrenceSchema.parse({ freq: "weekly", byWeekday: [4, 2, 4] })).toMatchObject({ byWeekday: [2, 4] })
    expect(recurrenceSchema.parse({ freq: "monthly", byWeekday: [4] })).toMatchObject({ byWeekday: [] })
  })
})
