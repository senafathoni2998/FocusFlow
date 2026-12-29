/** @jest-environment node */
jest.mock("next/server", () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
}))
jest.mock("next/headers", () => ({
  headers: async () => new Map([["x-utc-offset", "420"]]), // Jakarta
  cookies: async () => new Map(),
}))

import { getMe, getSettings, updateMe } from "@/lib/services/profileService"
import { getDashboard } from "@/lib/services/analyticsService"
import { focusToday } from "@/lib/services/sessionService"
import { userClock } from "@/lib/userClock"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

beforeEach(() => {
  jest.resetAllMocks()
  prisma.user.update.mockImplementation(async ({ data }: { data: object }) => ({ id: "u1", ...data }))
})

describe("what a person can set", () => {
  it("keeps what was sent, and leaves the rest alone", async () => {
    expect(await updateMe("u1", { focusMin: 50 })).toMatchObject({ user: { id: "u1", focusMin: 50 } })
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "u1" }, data: { focusMin: 50 } }))
  })

  it("answers with everything but the password", async () => {
    await updateMe("u1", { name: "Dewi" })
    const { select } = prisma.user.update.mock.calls[0][0]
    expect(select).toMatchObject({ focusMin: true, shortBreakMin: true, longBreakMin: true, focusGoalMin: true, name: true })
    expect(select).not.toHaveProperty("password")
  })

  it("can take the goal away again", async () => {
    await updateMe("u1", { focusGoalMin: null })
    expect(prisma.user.update.mock.calls[0][0].data).toEqual({ focusGoalMin: null })
  })

  it.each([
    { focusMin: 0 }, { focusMin: 241 }, { focusMin: 12.5 }, { focusMin: "25" }, { focusMin: null },
    { shortBreakMin: 121 }, { longBreakMin: -1 }, { focusGoalMin: 0 }, { focusGoalMin: 1441 },
    { name: "x".repeat(101) }, { dayMinutes: [60, 60] }, { dayMinutes: [0, 0, 0, 0, 0, 0, 1441] }, { dayMinutes: [0, 0, 0, 0, 0, 0, -1] },
  ])("refuses %j", async (input) => {
    await expect(updateMe("u1", input)).rejects.toThrow()
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("has four hours a day for whoever never said otherwise", async () => {
    prisma.user.findUnique.mockResolvedValue({ focusMin: 25, dayMinutes: [] })
    expect((await getSettings("u1")).dayMinutes).toEqual(Array(7).fill(240))
    expect((await getMe("u1")).user.dayMinutes).toEqual(Array(7).fill(240))
    prisma.user.findUnique.mockResolvedValue({ focusMin: 25, dayMinutes: [0, 60, 60, 60, 60, 60, 0] })
    expect((await getSettings("u1")).dayMinutes).toEqual([0, 60, 60, 60, 60, 60, 0])
  })

  it("does not let anything else through", async () => {
    await updateMe("u1", { focusMin: 30, email: "someone@else.test", password: "x", id: "u2" })
    expect(prisma.user.update.mock.calls[0][0]).toMatchObject({ where: { id: "u1" }, data: { focusMin: 30 } })
    expect(Object.keys(prisma.user.update.mock.calls[0][0].data)).toEqual(["focusMin"])
  })
})

describe("focus so far today", () => {
  beforeEach(() => jest.useFakeTimers({ now: new Date("2026-12-28T18:30:00Z"), doNotFake: ["nextTick", "setImmediate"] })) // 01:30 on the 29th there
  afterEach(() => jest.useRealTimers())
  const session = (from: string, to: string | null) => ({ startTime: new Date(from), endTime: to && new Date(to) })

  it("adds up the pomodoros that ran to the end since midnight where the user is", async () => {
    prisma.focusSession.findMany.mockResolvedValue([
      session("2026-12-28T17:10:00Z", "2026-12-28T17:35:00Z"),
      session("2026-12-28T17:40:00Z", "2026-12-28T18:30:30Z"),
      session("2026-12-28T18:00:00Z", null),
    ])
    expect(await focusToday("u1", await userClock())).toBe(75)
    expect(prisma.focusSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "u1", status: "completed", type: "pomodoro", startTime: { gte: new Date("2026-12-28T17:00:00Z") } },
      }),
    )
  })

  it("is on the phone's first screen, next to the goal", async () => {
    prisma.goal = { count: jest.fn().mockResolvedValue(0) }
    prisma.habit = { count: jest.fn().mockResolvedValue(0) }
    prisma.task.findMany.mockResolvedValue([])
    prisma.user.findUnique.mockResolvedValue({ focusGoalMin: 120 })
    prisma.focusSession.findMany.mockResolvedValue([
      session("2026-12-28T03:00:00Z", "2026-12-28T03:25:00Z"), // the day before, there
      session("2026-12-28T17:10:00Z", "2026-12-28T17:35:00Z"),
    ])
    expect(await getDashboard("u1")).toMatchObject({ focusMinutesToday: 25, focusMinutesThisWeek: 50, focusGoalMin: 120 })
  })
})
