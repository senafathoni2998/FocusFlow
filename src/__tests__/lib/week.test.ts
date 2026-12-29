import type { Task } from "@/types/task"
import { arrange, leftToday, planWeek, timeLeft, type WeekTask } from "@/lib/week"

const MON = "2026-12-28"
const [TUE, WED, THU, FRI, SAT, SUN] = ["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]
let made = 0
const task = (title: string, due: string | null, min: number | null = 60, given: Partial<WeekTask> = {}): WeekTask => ({
  id: title, title, status: "todo", priority: "none", order: (made += 10),
  dueDate: due && `${due}T00:00`, timeEstimateMin: min, ...given,
})
/** Two hours a day, and Sunday off. */
const HOURS = [0, 120, 120, 120, 120, 120, 120]
const week = (tasks: Task[], { left = 120, from = MON, today = MON } = {}) =>
  planWeek({ from, today, tasks, dayMinutes: HOURS, leftToday: left })
const titles = (tasks: Task[]) => tasks.map((t) => t.title)
const moves = (tasks: Task[], given = {}) =>
  Object.fromEntries(arrange(week(tasks, given)).map(({ task, to }) => [task.title, to]))

describe("what a week holds", () => {
  it("has seven days from the first on, over the end of a year, each with its room", () => {
    const { days } = week([])
    expect(days.map((d) => d.day)).toEqual([MON, TUE, WED, THU, FRI, SAT, SUN])
    expect(days.map((d) => d.room)).toEqual([120, 120, 120, 120, 120, 120, 0])
  })

  it("puts a task on its day, a late one on today, and one without a day aside", () => {
    const { days, waiting } = week([
      task("late", "2026-12-20"), task("mon", MON), task("tue", TUE), task("later", "2027-01-04"), task("some day", null),
    ])
    expect(titles(days[0].tasks)).toEqual(["late", "mon"])
    expect(titles(days[1].tasks)).toEqual(["tue"])
    expect(titles(waiting)).toEqual(["some day"])
    expect(days.flatMap((d) => titles(d.tasks))).not.toContain("later")
  })

  it("does not show late ones in a week that comes after this one", () => {
    const { days } = week([task("late", "2026-12-20"), task("next", "2027-01-05")], { from: "2027-01-04" })
    expect(days.flatMap((d) => titles(d.tasks))).toEqual(["next"])
  })

  it("adds up the time that is left, and what comes round again takes its time too", () => {
    const { days } = week([
      task("half done", MON, 90, { actualMin: 50 }),
      task("nobody knows", MON, null),
      task("daily", MON, 15, { recurrence: { freq: "daily" }, later: [TUE, WED] }),
    ])
    expect(days.map((d) => d.minutes)).toEqual([55, 15, 15, 0, 0, 0, 0])
    expect(titles(days[1].again)).toEqual(["daily"])
    expect(days[1].tasks).toEqual([])
  })

  it("has a late one only once today, also when it is due again", () => {
    const { days } = week([task("daily", "2026-12-26", 15, { recurrence: { freq: "daily" }, later: ["2026-12-27", MON, TUE] })])
    expect(days.slice(0, 3).map((d) => d.minutes)).toEqual([15, 15, 0])
  })

  it("starts with what matters most", () => {
    const { days } = week([task("b", MON), task("a", MON, 60, { priority: "high" }), task("c", MON, 60, { priority: "low" })])
    expect(titles(days[0].tasks)).toEqual(["a", "c", "b"])
  })
})

describe("the time a task takes", () => {
  it.each([
    [{ timeEstimateMin: null }, null],
    [{ timeEstimateMin: 90 }, 90],
    [{ timeEstimateMin: 90, actualMin: 50 }, 40],
    [{ timeEstimateMin: 90, actualMin: 100 }, 0],
    // What was spent on it is of all the times before.
    [{ timeEstimateMin: 15, actualMin: 400, recurrence: { freq: "daily" } }, 15],
  ])("%j", (given, minutes) => expect(timeLeft({ ...task("x", MON), ...given })).toBe(minutes))
})

describe("what is left of today", () => {
  const at = (hour: number, minute = 0) => new Date(2026, 11, 28, hour, minute)
  it.each([
    [at(7), 0, 240, "all of it in the morning"],
    [at(15), 0, 120, "half of it when half the day is over"],
    [at(9), 180, 60, "no more than what was not used yet"],
    [at(14, 50), 0, 135, "in quarters of an hour, rounded up"],
    [at(23), 0, 0, "nothing at night"],
    [at(9), 300, 0, "nothing after more than that"],
  ])("%s with %s done", (now, done, minutes) => expect(leftToday(240, now, done)).toBe(minutes))
})

describe("arranging", () => {
  it("moves what matters least to the next day with room, and no more than it has to", () => {
    expect(
      moves([
        task("high", MON, 60, { priority: "high" }), task("medium", MON, 60, { priority: "medium" }), task("low", MON, 60, { priority: "low" }),
        task("tuesday", TUE, 90),
      ]),
    ).toEqual({ low: WED })
  })

  it("moves the longest of those that matter the same, so that fewer have to move", () => {
    expect(moves([task("short", MON, 30), task("long", MON, 90), task("middle", MON, 60)])).toEqual({ long: TUE })
  })

  it("leaves alone what was put there for a reason", () => {
    expect(
      moves([
        task("high", MON, 60, { priority: "high" }),
        task("under way", MON, 60, { status: "in-progress" }),
        task("weekly", MON, 60, { recurrence: { freq: "weekly" } }),
        task("at nine", MON, 60, { reminders: [{ id: "r", triggerAt: "x" }] }),
      ]),
    ).toEqual({})
  })

  it("moves another one when the first fits nowhere", () => {
    expect(moves([task("whole day", MON, 200), task("small", MON, 30)])).toEqual({ small: TUE })
  })

  it("counts what it has moved already, and days off have no room", () => {
    const three = ["a", "b", "c"].map((title) => task(title, FRI, 100))
    expect(moves([...three])).toEqual({ a: SAT }) // the third has nowhere to go
    expect(moves([task("x", SAT, 100), task("y", SAT, 100)])).toEqual({})
  })

  it("gives a day to what has none, what matters most first, and takes today while there is room", () => {
    expect(
      moves([
        task("idea", null, 60), task("urgent", null, 60, { priority: "high" }), task("long", null, 120), task("monday", MON, 30),
      ], { left: 90 }),
    ).toEqual({ urgent: MON, idea: TUE, long: WED })
  })

  it("does not put a task before the day it can start", () => {
    expect(
      moves([task("part to come", null, 60, { startDate: `${THU}T00:00` }), task("late start", MON, 200, { startDate: `${WED}T00:00` })]),
    ).toEqual({ "part to come": THU })
  })

  it("does not guess how long something takes", () => {
    expect(moves([task("idea", null, null), task("spent", null, 30, { actualMin: 30 })])).toEqual({})
  })

  it("moves a late one like the others of today", () => {
    expect(moves([task("late", "2026-12-20", 60), task("today", MON, 90, { priority: "low" })])).toEqual({ late: TUE })
  })

  it("has nothing to do when all fits", () => {
    expect(moves([task("a", MON, 120), task("b", TUE, 120)])).toEqual({})
  })
})
