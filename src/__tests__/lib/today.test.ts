import { formatMinutes } from "@/lib/duration"
import { longDay, otherDays, planFor, shortDay, startsLater } from "@/lib/today"
import type { Task } from "@/types/task"

const DAY = "2026-12-28" // a Monday

let made = 0
const task = (title: string, given: Partial<Task> = {}): Task => ({
  id: title, title, status: "todo", priority: "none", order: (made += 10), dueDate: `${DAY}T00:00:00`, ...given,
})
const titles = (tasks: Task[]) => tasks.map((t) => t.title)

describe("planFor", () => {
  it("has what is overdue, what is due and what was done that day", () => {
    const plan = planFor(DAY, [
      task("due"),
      task("begun", { status: "in-progress" }),
      task("late", { dueDate: "2026-12-27T00:00:00" }),
      task("later", { dueDate: "2026-12-29T00:00:00" }),
      task("some day", { dueDate: null }),
      task("given up", { status: "wont-do" }),
      task("a step", { parentTaskId: "due" }),
      task("done", { status: "completed", completedAt: `${DAY}T09:12:00` }),
      task("done without a date", { status: "completed", dueDate: null, completedAt: `${DAY}T23:59:59` }),
      task("done yesterday", { status: "completed", completedAt: "2026-12-27T23:59:59" }),
      task("done long ago", { status: "completed", completedAt: null }),
    ])
    expect(titles(plan.overdue)).toEqual(["late"])
    expect(titles(plan.today)).toEqual(["due", "begun"])
    expect(titles(plan.done)).toEqual(["done without a date", "done"]) // the last one first
  })

  it("puts the most urgent first, and the oldest of what is late", () => {
    const plan = planFor(DAY, [
      task("low", { priority: "low" }),
      task("one", { order: 30 }),
      task("two", { order: 20 }),
      task("high", { priority: "high" }),
      task("late", { dueDate: "2026-12-26T00:00:00" }),
      task("late and high", { dueDate: "2026-12-26T00:00:00", priority: "high" }),
      task("very late", { dueDate: "2026-11-01T00:00:00" }),
    ])
    expect(titles(plan.today)).toEqual(["high", "low", "two", "one"])
    expect(titles(plan.overdue)).toEqual(["very late", "late and high", "late"])
  })

  it("adds up what is planned, of what is still to be done", () => {
    const plan = planFor(DAY, [
      task("a", { timeEstimateMin: 90 }),
      task("b"),
      task("late", { timeEstimateMin: 45, dueDate: "2026-12-27T00:00:00" }),
      task("done", { timeEstimateMin: 60, status: "completed", completedAt: `${DAY}T09:00:00` }),
    ])
    expect(plan.minutes).toBe(135)
  })
})

it("offers tomorrow and the same day next week", () => {
  expect(otherDays("2026-12-28")).toEqual([
    { label: "Today", day: "2026-12-28" },
    { label: "Tomorrow", day: "2026-12-29" },
    { label: "Next week", day: "2027-01-04" },
  ])
})

it("names a day", () => {
  expect(shortDay("2026-12-28")).toBe("Mon, Dec 28")
  expect(longDay("2026-12-28")).toBe("Monday, December 28")
})

it.each([[0, "0m"], [45, "45m"], [60, "1h"], [190, "3h 10m"]])("says %i minutes as %s", (minutes, said) => {
  expect(formatMinutes(minutes)).toBe(said)
})

it("knows what can't be started yet: not what can from today on, nor what is done", () => {
  const starts = (day: string | null, status = "todo", due: string | null = null) =>
    startsLater(task("x", { status, dueDate: due, startDate: day && `${day}T00:00` }), DAY)
  expect(starts("2026-12-29")).toBe(true)
  expect(starts(DAY)).toBe(false)
  expect(starts(null)).toBe(false)
  expect(starts("2026-12-29", "completed")).toBe(false)
  expect(starts("2026-12-29", "todo", `${DAY}T00:00`)).toBe(false) // due already: it must not be missed
})
