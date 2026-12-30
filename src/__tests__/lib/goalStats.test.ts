import { afterStep, computeGoalProgress, goalPercent, MOST_COUNTED } from "@/lib/goalStats"
import type { Goal } from "@/types/goal"

const NOW = new Date(2026, 6, 15, 12, 0, 0) // Wed 15 Jul 2026, local

const mk = (o: Partial<Goal> = {}): Goal => ({
  id: "g1",
  title: "Goal",
  icon: "🎯",
  color: "primary",
  progressType: o.progressType ?? "manual",
  targetValue: o.targetValue ?? null,
  currentValue: o.currentValue ?? 0,
  unit: o.unit ?? null,
  manualProgress: o.manualProgress ?? 0,
  targetDate: o.targetDate ?? null,
  status: o.status ?? "active",
  taskTotal: o.taskTotal,
  taskCompleted: o.taskCompleted,
})

// Target dates are calendar-day deadlines stored at UTC midnight.
const utcDate = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d))

it("a step stays between nothing and the most there can be, and leaves no tail of digits", () => {
  expect([afterStep(3, 2.5), afterStep(1.2, -1), afterStep(2, -5)]).toEqual([5.5, 0.2, 0])
  expect([afterStep(2_500_000, 1), afterStep(MOST_COUNTED - 1.5, 1), afterStep(MOST_COUNTED - 0.5, 1)]).toEqual([
    2_500_001, MOST_COUNTED - 0.5, MOST_COUNTED,
  ])
})

describe("goalPercent", () => {
  it("manual: clamps to 0-100", () => {
    expect(goalPercent(mk({ manualProgress: 40 }))).toBe(40)
    expect(goalPercent(mk({ manualProgress: 150 }))).toBe(100)
    expect(goalPercent(mk({ manualProgress: -5 }))).toBe(0)
  })

  it("numeric: current / target, rounded and clamped", () => {
    expect(goalPercent(mk({ progressType: "numeric", currentValue: 5, targetValue: 12 }))).toBe(42)
    expect(goalPercent(mk({ progressType: "numeric", currentValue: 20, targetValue: 10 }))).toBe(100)
  })

  it("numeric: zero or absent target = 0 (no divide by zero)", () => {
    expect(goalPercent(mk({ progressType: "numeric", currentValue: 5, targetValue: 0 }))).toBe(0)
    expect(goalPercent(mk({ progressType: "numeric", currentValue: 5, targetValue: null }))).toBe(0)
  })

  it("tasks: completed / total, with no tasks = 0", () => {
    expect(goalPercent(mk({ progressType: "tasks", taskCompleted: 3, taskTotal: 4 }))).toBe(75)
    expect(goalPercent(mk({ progressType: "tasks", taskCompleted: 0, taskTotal: 0 }))).toBe(0)
  })
})

describe("computeGoalProgress", () => {
  it("is achieved when percent reaches 100", () => {
    const p = computeGoalProgress(mk({ manualProgress: 100 }), NOW)
    expect(p.percent).toBe(100)
    expect(p.isAchieved).toBe(true)
  })

  it("is achieved when status is 'achieved' regardless of percent", () => {
    expect(computeGoalProgress(mk({ status: "achieved", manualProgress: 10 }), NOW).isAchieved).toBe(true)
  })

  it("no target date = null countdown, never overdue", () => {
    const p = computeGoalProgress(mk(), NOW)
    expect(p.daysRemaining).toBeNull()
    expect(p.isOverdue).toBe(false)
  })

  it("counts whole days to a future deadline", () => {
    const p = computeGoalProgress(mk({ targetDate: utcDate(2026, 6, 25) }), NOW)
    expect(p.daysRemaining).toBe(10)
    expect(p.isOverdue).toBe(false)
  })

  it("a past deadline is overdue when unachieved", () => {
    const p = computeGoalProgress(mk({ targetDate: utcDate(2026, 6, 10) }), NOW)
    expect(p.daysRemaining).toBe(-5)
    expect(p.isOverdue).toBe(true)
  })

  it("a past deadline is not overdue once achieved", () => {
    const p = computeGoalProgress(mk({ targetDate: utcDate(2026, 6, 10), status: "achieved" }), NOW)
    expect(p.isOverdue).toBe(false)
  })
})

describe("the pace of a goal", () => {
  // Set on December 1st, for the 31st: thirty days.
  const books = (done: number, given: Partial<Goal> = {}): Goal => ({
    id: "g", title: "Read", icon: "📚", color: "primary", progressType: "numeric", targetValue: 12, currentValue: done,
    manualProgress: 0, status: "active", createdAt: new Date(2026, 11, 1, 18), targetDate: "2026-12-31T00:00:00.000Z", ...given,
  })
  const on = (day: number, goal: Goal) => computeGoalProgress(goal, new Date(2026, 11, day, 9)).pace

  it("is where it would be today, going evenly to its date", () => {
    expect(on(16, books(6))).toEqual({ expected: 50, behind: 0, doneBy: "2026-12-31" })
    expect(on(16, books(3))).toEqual({ expected: 50, behind: 3, doneBy: "2027-01-30" })
    expect(on(31, books(11))).toMatchObject({ expected: 100, behind: 1 })
  })

  it("counts whole books, and more than a few percent of a guess", () => {
    expect(on(6, books(1.5))).toMatchObject({ expected: 17, behind: 0 }) // two by now
    expect(on(19, books(3))).toMatchObject({ expected: 60, behind: 4 }) // of 7.2
    expect(on(16, books(0, { progressType: "manual", manualProgress: 46 }))).toMatchObject({ behind: 0 })
    expect(on(16, books(0, { progressType: "manual", manualProgress: 40 }))).toMatchObject({ behind: 10 })
    expect(on(16, books(0, { progressType: "tasks", taskTotal: 4, taskCompleted: 1 }))).toMatchObject({ behind: 1 })
  })

  it("does not say when it is done before there is anything to go by", () => {
    expect(on(3, books(1))!.doneBy).toBeNull()
    expect(on(16, books(0))).toMatchObject({ behind: 6, doneBy: null })
  })

  it.each([
    ["on its first day", 1, books(0)],
    ["without a date", 16, books(3, { targetDate: null })],
    ["when it is late", 16, books(3, { targetDate: "2026-12-10T00:00:00.000Z" })],
    ["when it is achieved", 16, books(12)],
    ["when it was put away", 16, books(3, { status: "archived" })],
    ["without anything to reach", 16, books(0, { targetValue: null })],
  ])("has nothing to say %s", (_, day, goal) => expect(on(day, goal)).toBeNull())
})
