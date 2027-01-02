/**
 * @jest-environment node
 *
 * What the assistant is shown. It goes along with every question, so it has to stay small,
 * and what it leaves out has to be found with "look".
 */
import { listsFor } from "@/lib/chat/lists"
import type { ChatRow } from "@/lib/chat/port"
import { DUE_REMINDER_TAKE } from "@/lib/reminderWindow"
import type { UserClock } from "@/lib/userClock"

/** Thursday, by a clock seven hours ahead of the server. */
const NOW = new Date(2026, 11, 31, 6, 45)
const AHEAD = 7 * 3_600_000
const clock: UserClock = {
  now: NOW,
  at: (d) => new Date(d.getTime() + AHEAD),
  momentOf: (d) => new Date(d.getTime() - AHEAD),
}

const none = { tasks: [], goals: [], habits: [], reminders: [] }
const shown = (rows: Partial<Record<keyof typeof none, ChatRow[]>>) => listsFor({ ...none, ...rows }, clock)
/** The lines under a heading. */
const under = (heading: string, text: string) =>
  text.split("\n\n").find((part) => part.startsWith(heading))?.split("\n").slice(1)

const task = (id: string, over: ChatRow = {}): ChatRow => ({ id, title: id, status: "todo", priority: "none", ...over })

it("says which day it is, and what there is none of", () => {
  expect(shown({}).text).toBe(
    [
      "Today is Thursday, December 31, 2026 (2026-12-31).",
      "OPEN TASKS: none",
      "FINISHED TODAY: none",
      "GOALS: none",
      "HABITS: none",
      "REMINDERS THAT ARE DUE: none",
    ].join("\n\n"),
  )
})

describe("tasks", () => {
  it("are the open ones, by day, with what is not as usual about them", () => {
    const { text } = shown({
      tasks: [
        task("c1aaaaplan", { title: "Plan", dueDate: new Date(2027, 0, 1), priority: "medium", status: "in-progress" }),
        task("c1aaaaread", { title: "Read\nchapter 4" }),
        // The phone gets the day as a text.
        task("c1aaaacall", { title: "Call", dueDate: "2026-12-31", priority: "high" }),
        task("c1aaaarent", { title: "Rent", dueDate: "2026-12-30" }),
        task("c1aaaastep", { title: "Draft", parentTaskId: "c1aaaaplan" }),
        task("c1aaaadone", { title: "Done", status: "completed", completedAt: new Date(2026, 11, 1) }),
        task("c1aaaaskip", { title: "Skipped", status: "wont-do", completedAt: null }),
      ],
    })

    expect(text).toContain("OPEN TASKS (5):")
    expect(under("OPEN TASKS", text)).toEqual([
      "[rent] Rent | overdue since Wed 2026-12-30",
      "[call] Call | today | high",
      "[plan] Plan | Fri 2027-01-01 | medium | in progress",
      "[read] Read chapter 4",
      "[step] Draft | step of [plan]",
    ])
    expect(text).not.toMatch(/Done|Skipped|c1aaaa/)
  })

  it("finished today are there too, by the clock of the user", () => {
    const { text } = shown({
      tasks: [
        // 00:10 and 23:50 on the clock of the user, both still or already the 30th on that of the server.
        task("early", { status: "completed", completedAt: new Date(2026, 11, 30, 17, 10) }),
        task("late", { status: "completed", completedAt: new Date(2026, 11, 30, 16, 50) }),
        task("gone", { status: "wont-do", completedAt: "2026-12-30T20:00:00.000" }),
      ],
    })
    expect(under("FINISHED TODAY", text)).toEqual(["[gone] gone | given up Thu 2026-12-31", "[arly] early | finished Thu 2026-12-31"])
  })

  it("with a year that somebody mistyped do not take the assistant down", () => {
    const { text } = shown({
      tasks: [task("web1", { dueDate: new Date(202, 11, 28) }), task("app1", { dueDate: "202-12-28" }), task("web2", { dueDate: new Date(20270, 0, 1) }), task("app2", { dueDate: "20270-01-01" })],
      goals: [{ id: "goal", title: "Far", status: "active", progressType: "manual", targetDate: new Date(Date.UTC(20270, 0, 1)) }],
    })
    expect(under("OPEN TASKS", text)).toEqual([
      expect.stringMatching(/^\[web1\] web1 \| overdue since \w{3} 0202-12-28$/),
      expect.stringMatching(/^\[app1\] app1 \| overdue since \w{3} 0202-12-28$/),
      expect.stringMatching(/^\[web2\] web2 \| \w{3} 20270-01-01$/),
      expect.stringMatching(/^\[app2\] app2 \| \w{3} 20270-01-01$/),
    ])
    expect(text).toContain("Far | 0% | until ")
  })

  it("are cut between signs, not through one: Claude refuses half an emoji", () => {
    const { text } = shown({ tasks: [task("long", { title: `${"x".repeat(99)}😀 and more` })] })
    expect(text).toContain(`${"x".repeat(99)}…`)
    expect(text.isWellFormed()).toBe(true)
  })

  it("of any number stay within their room, with the most urgent first", () => {
    const tasks = Array.from({ length: 600 }, (_, i) =>
      task(`c${String(i).padStart(8, "0")}`, { title: `Task ${i} ${"x".repeat(i % 7 ? 20 : 400)}`, dueDate: new Date(2027, 0, 600 - i) }))
    const { text } = shown({ tasks })

    expect(text.length).toBeLessThan(4000)
    const lines = under("OPEN TASKS", text)!
    expect(lines[0]).toContain("Task 599")
    expect(text).toContain(`OPEN TASKS (the first ${lines.length} of 600, "look" for a word, a priority or a month to see others):`)
    // A title that goes on and on takes no room from the others.
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThan(160)
    expect(lines.length).toBeGreaterThan(30)
  })
})

describe("goals", () => {
  const goal = (id: string, over: ChatRow): ChatRow => ({ id, title: id, status: "active", manualProgress: 0, currentValue: 0, ...over })

  it("say how far they are in their own measure", () => {
    const { text } = shown({
      goals: [
        goal("book", { title: "Read 12 books", progressType: "numeric", currentValue: 6, targetValue: 12, unit: "books", targetDate: new Date("2027-03-01T00:00:00Z") }),
        goal("save", { title: "Save up", progressType: "manual", manualProgress: 40, status: "achieved" }),
        goal("move", { title: "Move house", progressType: "tasks", taskCompleted: 3, taskTotal: 8 }),
        goal("runs", { title: "Run", progressType: "numeric", currentValue: 5 }),
      ],
    })
    expect(under("GOALS", text)).toEqual([
      "[book] Read 12 books | 6 of 12 books, 50% | until Mon 2027-03-01",
      "[save] Save up | 40% | achieved",
      "[move] Move house | 3 of 8 tasks, 38%",
      "[runs] Run | 5, without a target",
    ])
  })
})

describe("habits", () => {
  const habit = (id: string, over: ChatRow = {}): ChatRow => ({
    id, name: id, frequencyType: "daily", weekdays: [], goalType: "achieve", targetAmount: 1, unit: null, createdAt: new Date(2026, 11, 1), checkIns: [], ...over,
  })

  it("say how today stands, from the check-ins or from what was made of them", () => {
    const { text } = shown({
      habits: [
        habit("read", { name: "Read", checkIns: [{ date: new Date("2026-12-31T00:00:00Z"), amount: 1 }, { date: new Date("2026-12-30T00:00:00Z"), amount: 1 }] }),
        habit("cups", { name: "Water", goalType: "amount", targetAmount: 8, unit: "glasses", stats: { currentStreak: 1, streakUnit: "day", todayDone: false, todayAmount: 3, monthlyRate: 80 } }),
        habit("gyms", { name: "Gym", frequencyType: "weekly", weeklyTarget: 3, stats: { currentStreak: 2, streakUnit: "week", todayDone: false, todayAmount: 0, monthlyRate: 50, weeklyProgress: 1 } }),
      ],
    })
    expect(under("HABITS", text)).toEqual([
      "[read] Read | done today | streak 2 days | 6% this month",
      "[cups] Water | 3 of 8 glasses today | streak 1 day | 80% this month",
      "[gyms] Gym | not yet today | 1 of 3 this week | streak 2 weeks | 50% this month",
    ])
  })
})

it("say what is there when there is no room for them, and keep what cannot be looked up", () => {
  const { without } = shown({ reminders: [{ id: "r1", triggerAt: new Date(2026, 11, 31, 2), task: { id: "t1", title: "Dentist" } }] })
  expect(without).toBe([
    "Today is Thursday, December 31, 2026 (2026-12-31).",
    'There is no room for the tasks, goals and habits now. They are there to "look" up.',
    "REMINDERS THAT ARE DUE (1):\nDentist | Thu 2026-12-31 09:00",
  ].join("\n\n"))
})

it("reminders ring at the time on the clock of the user, and need no ID", () => {
  const { text } = shown({ reminders: [{ id: "r1", triggerAt: new Date(2026, 11, 31, 2), task: { id: "t1", title: "Dentist" } }, { id: "r2", triggerAt: "2026-12-30T20:30:00.000", task: null }] })
  expect(under("REMINDERS THAT ARE DUE", text)).toEqual(["Dentist | Thu 2026-12-31 09:00", "A task | Thu 2026-12-31 03:30"])
})

it("reminders are all there, however long the titles are: they cannot be looked up", () => {
  const reminders = Array.from({ length: DUE_REMINDER_TAKE }, (_, i) => ({ id: `r${i}`, triggerAt: NOW, task: { id: `t${i}`, title: `${i} ${"and so on ".repeat(20)}` } }))
  const { text, without } = shown({ reminders })
  for (const told of [text, without]) {
    expect(told).toContain(`REMINDERS THAT ARE DUE (${DUE_REMINDER_TAKE}):\n0 and so on`)
    expect(under("REMINDERS THAT ARE DUE", told)).toHaveLength(DUE_REMINDER_TAKE)
  }
})

describe("the short ones for ids", () => {
  it("lead back to the whole one, however the model writes them", () => {
    const { idOf, nameOf } = shown({ tasks: [task("cm4x0001abcd", { title: "Rent" })], goals: [{ id: "cm4x0002efgh", title: "Save", status: "active", progressType: "manual" }] })
    expect(["abcd", " [abcd]", "[efgh]"].map(idOf)).toEqual(["cm4x0001abcd", "cm4x0001abcd", "cm4x0002efgh"])
    expect(nameOf("cm4x0002efgh")).toBe("Save")
  })

  it("never stand for something else: what is made up stays as it is, and is not found", () => {
    const { idOf, nameOf } = shown({ tasks: [task("cm4x0001abcd")] })
    expect(idOf("abce")).toBe("abce")
    expect(nameOf("abce")).toBeUndefined()
    // An object would be a filter to the database, and find the first task that fits.
    expect([undefined, null, 7, { contains: "" }].map((sent) => idOf(sent))).toEqual(["", "", "", ""])
    expect(idOf("cm4x0001abcd")).toBe("cm4x0001abcd")
  })

  it("are as long as it takes to tell all of them apart", () => {
    const { text, idOf } = shown({ tasks: [task("cm4x000zabcd"), task("cm4x000yabcd"), task("cm4x000xefgh")], habits: [{ id: "cm4x000wefgh", name: "Read", stats: {} }] })
    expect(text).toContain("[zabcd]")
    expect(text).toContain("[wefgh]")
    expect(idOf("yabcd")).toBe("cm4x000yabcd")
    expect(idOf("abcd")).toBe("abcd") // which of the two?
  })
})

describe("look", () => {
  const many = shown({
    tasks: [
      ...Array.from({ length: 400 }, (_, i) => task(`open${String(i).padStart(4, "0")}`, { title: `Open number ${i}`, dueDate: new Date(2027, 0, 1 + i) })),
      task("cx01", { title: "Pay the RENT of December", status: "completed", completedAt: new Date(2026, 11, 2) }),
      task("cx02", { title: "Rent a car", status: "completed", completedAt: new Date(2026, 11, 20) }),
      task("cx03", { title: "Old", status: "completed", completedAt: null }),
    ],
    goals: [{ id: "g1", title: "Save", status: "active", progressType: "manual", manualProgress: 1 }],
  })

  it("has the finished tasks, the last one first", () => {
    expect(many.look({ what: "finished tasks" })).toBe(
      ["FINISHED TASKS (3):", "[cx02] Rent a car | finished Sun 2026-12-20", "[cx01] Pay the RENT of December | finished Wed 2026-12-02", "[cx03] Old | finished"].join("\n"),
    )
  })

  // The list may have made way for it by then, and with it the ones that are most urgent.
  it("begins with the most urgent, also when those were there already", () => {
    const more = many.look({ what: "open tasks" }).split("\n")
    expect(more[0]).toBe(`OPEN TASKS (the first ${more.length - 1} of 400, "look" for a word, a priority or a month to see others):`)
    expect(more[1]).toContain("Open number 0 |")
    expect(more.length).toBeGreaterThan(30)
    expect(more.join("\n").length).toBeLessThan(3000)
  })

  it("shows a list again that was there in full, and does not say that there is nothing", () => {
    expect(many.look({ what: "goals" })).toBe("GOALS (1):\n[g1] Save | 1%")
  })

  it("finds a priority or a month too, so that everything can be reached", () => {
    const { text, look } = shown({
      tasks: [
        ...Array.from({ length: 300 }, (_, i) => task(`${String(i).padStart(4, "0")}high`, { title: `Open ${i}`, dueDate: new Date(2027, 0, 1 + i) })),
        task("last", { title: "No day, but it matters", priority: "high" }),
      ],
    })
    expect(text).not.toContain("it matters")
    // Not the IDs, which end in that here.
    expect(look({ what: "open tasks", search: "high" })).toBe('OPEN TASKS WITH "high" (1):\n[last] No day, but it matters | high')
    expect(look({ what: "open tasks", search: "2027-10" }).split("\n")).toHaveLength(1 + 27)
    // And in the words of a sentence, which are not all in the line.
    expect(look({ what: "open tasks", search: "High priority" })).toMatch(/\(1\):\n\[last\]/)
    expect(look({ what: "open tasks", search: "due 2027-10" }).split("\n")).toHaveLength(1 + 27)
  })

  it("finds what is due today by its date as well", () => {
    const { look } = shown({ tasks: [task("t1", { title: "Call", dueDate: "2026-12-31" }), task("t2", { title: "Rent", dueDate: "2027-01-01" })] })
    for (const search of ["2026-12", "2026-12-31", "thu", "today"])
      expect(look({ what: "open tasks", search })).toBe(`OPEN TASKS WITH "${search}" (1):\n[t1] Call | today`)
  })

  it("finds words anywhere in a title, also in what was shown already", () => {
    expect(many.look({ what: "finished tasks", search: "december rent" }).split("\n")).toEqual([
      'FINISHED TASKS WITH "december rent" (1):',
      "[cx01] Pay the RENT of December | finished Wed 2026-12-02",
    ])
    expect(many.look({ what: "goals", search: "car" })).toBe('GOALS WITH "car": none')
  })

  it("takes whatever a model may send", () => {
    expect(many.look({ what: "goals", search: 7 })).toContain("GOALS")
    expect(many.look({ what: "constructor" })).toContain("OPEN TASKS")
    expect(many.look({})).toContain("OPEN TASKS")
  })
})
