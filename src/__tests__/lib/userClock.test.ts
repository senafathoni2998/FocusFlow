/**
 * @jest-environment node
 *
 * "Today" is where the user is.
 *
 * It is half past midnight on Monday the 28th there, and still Sunday afternoon by
 * the server's clock: Jakarta, and a server in UTC. Whatever asks what day it is
 * has to say Monday. For the first seven hours of every day, nothing here did.
 */
jest.mock("next/server", () => ({
  NextResponse: class {
    static json = (data: unknown) => ({ json: async () => data })
    headers: Headers
    constructor(_: unknown, init: ResponseInit) {
      this.headers = new Headers(init.headers)
    }
  },
}))
jest.mock("@/lib/services/exportService", () => ({
  ...jest.requireActual("@/lib/services/exportService"),
  buildExport: jest.fn(),
}))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/headers", () => ({ headers: jest.fn(), cookies: jest.fn() }))
const mockAsk = jest.fn()
jest.mock("openai", () => ({
  __esModule: true,
  default: class {
    chat = { completions: { create: (...a: unknown[]) => mockAsk(...a) } }
  },
}))

import { cookies, headers } from "next/headers"
import { auth } from "@/lib/auth"
import { userClock } from "@/lib/userClock"
import { runChat } from "@/lib/chat/core"
import { createServicePort } from "@/lib/chat/servicePort"
import { generateInsights } from "@/lib/openai"
import { getDashboard } from "@/lib/services/analyticsService"
import { getGoals } from "@/lib/services/goalService"
import { checkInHabit, getHabits } from "@/lib/services/habitService"
import * as taskService from "@/lib/services/taskService"
import { checkInHabit as checkInOnWeb } from "@/app/actions/habits"
import { completeTask as completeOnWeb } from "@/app/actions/tasks"
import { GET as analytics } from "@/app/api/analytics/route"
import { GET as weeklyReview } from "@/app/api/ai/weekly-review/route"
import { POST as quickAdd } from "@/app/api/ai/quick-add/route"
import { POST as taskEdit } from "@/app/api/ai/task-edit/route"
import { POST as chatOnWeb } from "@/app/api/chat/route"
import { GET as exportAll } from "@/app/api/export/route"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

/** A moment in December 2026, by the server's clock. */
const at = (day: number, hour = 0, minute = 0) => new Date(2026, 11, day, hour, minute)
/** How check-ins and goal deadlines are kept. */
const utcDay = (day: number) => new Date(Date.UTC(2026, 11, day))

const NOW = at(27, 17, 30)
const SEVEN_HOURS_AHEAD = String(7 * 60 - NOW.getTimezoneOffset())

/** What came with the request: a header from the phone, a cookie from a browser. */
function client({ header, cookie }: { header?: string; cookie?: string }) {
  ;(headers as jest.Mock).mockResolvedValue(new Map(header === undefined ? [] : [["x-utc-offset", header]]))
  ;(cookies as jest.Mock).mockResolvedValue(new Map(cookie === undefined ? [] : [["utc-offset", { value: cookie }]]))
}

const daily = (over: object = {}) => ({
  id: "h1",
  name: "Read",
  frequencyType: "daily",
  weekdays: [],
  goalType: "achieve",
  targetAmount: 1,
  createdAt: at(1),
  checkIns: [],
  ...over,
})
const ticked = (...days: number[]) => days.map((d) => ({ id: `c${d}`, date: utcDay(d), amount: 1 }))

beforeEach(() => {
  jest.resetAllMocks()
  jest.useFakeTimers({ now: NOW })
  client({ header: SEVEN_HOURS_AHEAD })
  ;(auth as jest.Mock).mockResolvedValue({ user: { id: "u1" } })
  process.env.GROQ_API_KEY = "test"
  mockAsk.mockResolvedValue({ choices: [{ message: { content: "ok" } }] })

  prisma.task = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
    update: jest.fn(),
    updateMany: jest.fn(),
  }
  prisma.focusSession.findMany = jest.fn().mockResolvedValue([])
  prisma.habit = {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(daily()),
    update: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
  }
  prisma.habitCheckIn = { findUnique: jest.fn(), upsert: jest.fn(), groupBy: jest.fn().mockResolvedValue([]) }
  prisma.goal = { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) }
  prisma.list = { findMany: jest.fn().mockResolvedValue([]) }
  prisma.reminder = { findMany: jest.fn().mockResolvedValue([]) }
  prisma.recurrenceRule = { update: jest.fn() }
  prisma.$transaction = jest.fn((ops) => Promise.all(ops))
})
afterEach(() => {
  jest.useRealTimers()
  delete process.env.GROQ_API_KEY
})

describe("userClock", () => {
  it("shows what the clock on the user's wall does", async () => {
    const clock = await userClock()

    expect(clock.now).toEqual(at(28, 0, 30))
    expect(clock.at(at(27, 2, 15))).toEqual(at(27, 9, 15))
  })

  it("says when it is that the clock on the wall shows something", async () => {
    const clock = await userClock()

    expect(clock.momentOf(at(28))).toEqual(at(27, 17))
  })

  it("takes a browser's word from its cookie", async () => {
    client({ cookie: SEVEN_HOURS_AHEAD })

    expect((await userClock()).now).toEqual(at(28, 0, 30))
  })

  it.each([
    ["does not say, like an app from before this", {}],
    ["talks nonsense", { header: "Asia/Jakarta" }],
    ["sends nothing in it", { header: "", cookie: "" }],
    ["is on no clock there is", { header: "99999" }],
  ])("is the server's own when the client %s", async (_, said) => {
    client(said)
    const clock = await userClock()

    expect(clock.now).toEqual(NOW)
    // Summer too, where the server's own clock changes.
    const summer = new Date(2026, 6, 15, 0, 30)
    expect(clock.at(summer)).toEqual(summer)
    expect(clock.momentOf(summer)).toEqual(summer)
  })

  it("is the server's own when nobody is asking", async () => {
    ;(headers as jest.Mock).mockRejectedValue(new Error("`headers` was called outside a request scope"))

    expect((await userClock()).now).toEqual(NOW)
  })
})

describe("habits", () => {
  it("one ticked just now is done, and yesterday's tick is not today's", async () => {
    prisma.habit.findMany.mockResolvedValue([
      daily({ checkIns: ticked(28) }),
      daily({ id: "h2", checkIns: ticked(26, 27) }),
    ])

    const [now, yesterday] = await getHabits("u1")

    expect(now.stats).toMatchObject({ day: "2026-12-28", todayDone: true, currentStreak: 1 })
    expect(yesterday.stats).toMatchObject({ todayDone: false, currentStreak: 2 })
  })

  it("one made just now has no missed day behind it", async () => {
    prisma.habit.findMany.mockResolvedValue([daily({ createdAt: at(27, 17, 10), checkIns: ticked(28) })])

    expect((await getHabits("u1"))[0].stats.monthlyRate).toBe(100)
  })

  it.each([
    ["the app", () => checkInHabit("u1", "h1", {})],
    ["the web", () => checkInOnWeb({ habitId: "h1" })],
  ])("a tick without a date from %s is for today", async (_, tick) => {
    await tick()

    expect(prisma.habitCheckIn.upsert.mock.calls[0][0].create.date).toEqual(utcDay(28))
  })
})

it("the phone's home screen", async () => {
  prisma.task.findMany.mockResolvedValue([
    { status: "todo", dueDate: at(27) },
    { status: "todo", dueDate: at(28) },
    { status: "completed", completedAt: at(27, 17, 10) },
    { status: "completed", completedAt: at(27, 16, 50) }, // ten to midnight, yesterday
    { status: "completed", completedAt: at(21, 17) }, // the first moment of the seven days shown
    { status: "completed", completedAt: at(21, 16, 59) },
  ])

  expect((await getDashboard("u1")).tasks).toMatchObject({
    overdue: 1,
    dueToday: 1,
    completedToday: 1,
    completedThisWeek: 3,
  })
  expect(prisma.focusSession.findMany.mock.calls[0][0].where.startTime).toEqual({ gte: at(21, 17) })
})

it("a goal's days left", async () => {
  const goal = { status: "active", progressType: "manual" }
  prisma.goal.findMany.mockResolvedValue([
    { ...goal, targetDate: utcDay(28) },
    { ...goal, targetDate: utcDay(27) },
  ])

  expect((await getGoals("u1")).map((g) => g.progress)).toMatchObject([
    { daysRemaining: 0, isOverdue: false },
    { daysRemaining: -1, isOverdue: true },
  ])
})

it.each([
  ["the app", () => taskService.completeTask("u1", "t1")],
  ["the web", () => completeOnWeb("t1")],
])("a task that repeats a day after it was done, done from %s", async (_, complete) => {
  // At five in the morning. Before four it would be the end of the day before.
  jest.setSystemTime(at(27, 22))
  prisma.task.findFirst.mockResolvedValue({
    id: "t1",
    dueDate: at(20),
    recurrence: { id: "r1", freq: "daily", anchorMode: "completion" },
    reminders: [],
  })
  await complete()

  expect(prisma.task.update.mock.calls[0][0].data.dueDate).toEqual(at(29))
})

it("the dashboard's charts", async () => {
  prisma.focusSession.findMany.mockResolvedValue([
    { type: "pomodoro", status: "completed", startTime: at(27, 17), endTime: at(27, 17, 25) },
  ])

  const data = await (await analytics(new Request("http://localhost/api/analytics"))).json()

  // Every day has its place, up to the user's today.
  expect(data.dailyData).toHaveLength(31)
  expect(data.dailyData[0]).toEqual({ date: "2026-11-28", minutes: 0, sessions: 0 })
  expect(data.dailyData.at(-1)).toEqual({ date: "2026-12-28", minutes: 25, sessions: 1 })
  expect(data.peakHours).toEqual([{ hour: 0, count: 1 }])
})

it("the weekly review", async () => {
  const review = await (await weeklyReview()).json()

  // From the user's midnight on the 22nd to the end of their 28th.
  const from = at(21, 17)
  const to = new Date(at(28, 17).getTime() - 1)
  expect(prisma.task.count.mock.calls[0][0].where.completedAt).toEqual({ gte: from, lte: to })
  expect(prisma.focusSession.findMany.mock.calls[0][0].where.startTime).toEqual({ gte: from, lte: to })
  const { date } = prisma.habit.findMany.mock.calls[0][0].select.checkIns.where
  expect(date.gte).toEqual(utcDay(22))
  expect(date.lte.getTime()).toBe(utcDay(29).getTime() - 1)
  expect(review).toMatchObject({ weekStart: from.toISOString(), weekEnd: to.toISOString() })
})

describe("what an AI is told", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const asked = (body: object): any => ({ json: async () => body })
  const told = () => JSON.stringify(mockAsk.mock.calls[0][0].messages)

  it.each([
    ["quick add", () => quickAdd(asked({ text: "Demo next friday" }))],
    ["editing a task", () => taskEdit(asked({ taskId: "t1", instruction: "move it to tomorrow" }))],
    ["the assistant", () => runChat(createServicePort("u1"), { message: "What is due tomorrow?" })],
  ])("%s", async (_, ask) => {
    prisma.task.findFirst.mockResolvedValue({ id: "t1", title: "Demo", tags: [] })
    await ask()

    expect(told()).toContain("Monday, December 28, 2026 (ISO: 2026-12-28)")
  })

  it("the assistant, of habits and reminders", async () => {
    prisma.habit.findMany.mockResolvedValue([daily({ checkIns: ticked(28) })])
    prisma.reminder.findMany.mockResolvedValue([{ id: "r1", triggerAt: at(28, 2), task: { title: "Demo" } }])
    await runChat(createServicePort("u1"), { message: "Did I read today?" })

    expect(told()).toMatch(/streak: 1 days, today: done/)
    expect(told()).toContain("Dec 28, 2026, 09:00 AM")
  })

  it.each([
    ["the app", () => runChat(createServicePort("u1"), { message: "How am I doing?" })],
    ["the web", () => chatOnWeb(asked({ message: "How am I doing?" }))],
  ])("the assistant on %s, when it looks something up", async (_, ask) => {
    prisma.habit.findMany.mockResolvedValue([daily({ createdAt: at(27, 17, 10), checkIns: ticked(28) })])
    prisma.reminder.findMany.mockResolvedValue([{ id: "r1", triggerAt: at(28, 2), task: { title: "Demo" } }])
    const lookedUp = async (name: string) => {
      mockAsk.mockClear()
      const message = { tool_calls: [{ id: "c1", type: "function", function: { name, arguments: "{}" } }] }
      mockAsk.mockResolvedValueOnce({ choices: [{ message }] })
      await ask()
      return JSON.parse(mockAsk.mock.calls[1][0].messages.at(-1).content)
    }

    expect((await lookedUp("listHabits")).habits).toMatchObject([{ todayDone: true, monthlyRate: 100 }])
    expect((await lookedUp("listDueReminders")).reminders).toMatchObject([{ triggerAt: "Dec 28, 2026, 09:00 AM" }])
  })

  it("the coach", async () => {
    const session = { type: "pomodoro", status: "completed", startTime: at(27, 17, 5), endTime: at(27, 17, 30) }
    await generateInsights([session], [], [{ status: "active", targetDate: utcDay(27) }], [
      daily({ checkIns: ticked(27) }),
    ])

    expect(told()).toContain("2026-12-28 00:05")
    expect(told()).toContain("(overdue: 1)")
    expect(told()).toMatch(/doneToday\\?":false/)
  })

  it("the coach, without an AI", async () => {
    delete process.env.GROQ_API_KEY
    const { insights } = await generateInsights([], [], [{ status: "active", targetDate: utcDay(27) }], [
      daily({ checkIns: ticked(27) }),
    ])

    expect(insights.join()).toMatch(/1 goal past their target date.*1 habit still need/)
  })
})

it("the name of an export", async () => {
  expect((await exportAll()).headers.get("Content-Disposition")).toContain("focusflow-export-2026-12-28.json")
})
