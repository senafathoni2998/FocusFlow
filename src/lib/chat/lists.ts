import { format, startOfDay } from "date-fns"
import { goalPercent } from "@/lib/goalStats"
import { habitStatsAt, localDayKey, type HabitStats } from "@/lib/habitStats"
import { DUE_REMINDER_TAKE } from "@/lib/reminderWindow"
import { isTerminalStatus } from "@/lib/taskConstants"
import type { ChatRow } from "@/lib/chat/port"
import type { UserClock } from "@/lib/userClock"
import type { Goal } from "@/types/goal"
import type { Habit } from "@/types/habit"

/**
 * What the assistant is shown of the tasks, goals and habits of a user.
 *
 * All of it goes along with every question, and the free plan of Groq takes 8,000 tokens a
 * minute, the answer included. With whole ids, and with everything that was ever finished,
 * one question about fifty tasks was more than that. So a line says what is not as usual and
 * nothing else, there is an end to each list, and the rest is there to be looked up.
 */

/** The most that a list takes, in characters. A line is sixty or so: over twenty tokens. */
const ROOM = {
  tasks: 3600, finished: 600, goals: 900, habits: 900, look: 2800,
  // All that there can be, with titles of any length. These cannot be looked up.
  reminders: DUE_REMINDER_TAKE * 125,
}

/**
 * Its beginning and its last `end` characters, if it is longer than that. Never half of an
 * emoji: Claude refuses a request with one in it.
 */
export function cut(text: string, most: number, end = 0): string {
  if (text.length <= most) return text
  const first = text.slice(0, most - end).replace(/[\ud800-\udbff]$/, "")
  return `${first}…${end ? text.slice(-end).replace(/^[\udc00-\udfff]/, "") : ""}`
}

const shortened = (title: string) => cut(title.replace(/\s+/g, " ").trim(), 100)

/** Its last characters, as many as it takes to tell all of them apart. */
function shortIds(ids: string[]): Map<string, string> {
  for (let length = 4; ; length++) {
    const short = new Map(ids.map((id) => [id, id.slice(-length)]))
    if (new Set(short.values()).size === short.size) return short
  }
}

/** "Fri 2027-01-01", for a day in the local getters of the date. */
const named = (day: Date) => (isNaN(day.getTime()) ? "some day" : format(day, "EEE yyyy-MM-dd"))

/**
 * The day of a task: a date from the web, or its name for the phone. That is taken apart, for
 * `new Date` does not read every year that somebody may have mistyped.
 */
function dayOf(due: Date | string): Date {
  if (due instanceof Date) return due
  const [year, month, day] = due.split("-").map((part) => parseInt(part))
  return new Date(year, month - 1, day)
}

interface Item {
  line: string
  /** What there is to find in it: all but its ID. */
  words: string
}

/** A heading, and as many of the items as there is room for. */
function section(
  heading: string,
  items: Item[],
  room: number,
  rest = '"look" for a word, a priority or a month to see others',
): string {
  let shown = 0
  for (let used = 0; shown < items.length; shown++) {
    used += items[shown].line.length + 1
    if (used > room) break
  }
  const count =
    items.length === 0 ? ": none"
    : shown < items.length ? ` (the first ${shown} of ${items.length}, ${rest}):`
    : ` (${shown}):`
  return [heading + count, ...items.slice(0, shown).map((item) => item.line)].join("\n")
}

export function listsFor(
  rows: { tasks: ChatRow[]; goals: ChatRow[]; habits: ChatRow[]; reminders: ChatRow[] },
  clock: UserClock,
) {
  const all = [...rows.tasks, ...rows.goals, ...rows.habits]
  // Not a number in the list. That would be another task as soon as the list is another,
  // and any that a model makes up would be one. These are the same every time, or nothing.
  const short = shortIds(all.map((row) => row.id))
  const whole = new Map([...short].map(([id, end]) => [end, id]))
  const titles = new Map(all.map((row) => [row.id, shortened(row.title ?? row.name)]))

  const item = (row: ChatRow, ...rest: unknown[]): Item => {
    const words = [titles.get(row.id), ...rest].filter(Boolean).join(" | ")
    return { line: `[${short.get(row.id)}] ${words}`, words: words.toLowerCase() }
  }

  const midnight = startOfDay(clock.now)
  const today = localDayKey(midnight)
  const dueSaid = (due: Date) =>
    localDayKey(due) === today ? "today" : `${due < midnight ? "overdue since " : ""}${named(due)}`

  const open = rows.tasks
    .filter((task) => !isTerminalStatus(task.status))
    .map((task) => ({ due: task.dueDate ? dayOf(task.dueDate) : null, task }))
    .sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) || 0)
    .map(({ task, due }) => {
      const { line, words } = item(
        task,
        due && dueSaid(due),
        task.priority !== "none" && task.priority,
        task.status === "in-progress" && "in progress",
        short.has(task.parentTaskId) && `step of [${short.get(task.parentTaskId)}]`,
      )
      // Also what a model looks for that is not in the line: the date of today, "high priority".
      return { line, words: `${words} due ${due ? named(due).toLowerCase() : ""} priority` }
    })

  const finished = rows.tasks
    .filter((task) => isTerminalStatus(task.status))
    .map((task) => ({ task, on: task.completedAt ? clock.at(new Date(task.completedAt)) : null }))
    .sort((a, b) => (b.on?.getTime() ?? 0) - (a.on?.getTime() ?? 0))
    .map(({ task, on }) => ({
      today: !!on && localDayKey(on) === today,
      ...item(task, [task.status === "wont-do" ? "given up" : "finished", on && named(on)].filter(Boolean).join(" ")),
    }))

  const goals = rows.goals.map((goal) => {
    const numeric = goal.progressType === "numeric"
    const measure = goal.progressType === "tasks" ? "tasks" : (goal.unit ?? "")
    const [done, of] = numeric ? [goal.currentValue ?? 0, goal.targetValue] : [goal.taskCompleted ?? 0, goal.taskTotal ?? 0]
    const percent = `${goalPercent(goal as Goal)}%`
    // The day is kept as midnight in UTC.
    const until = goal.targetDate && new Date(goal.targetDate)
    return item(
      goal,
      goal.progressType === "manual" ? percent
      : numeric && !of ? `${`${done} ${measure}`.trim()}, without a target`
      : `${`${done} of ${of} ${measure}`.trim()}, ${percent}`,
      until && `until ${named(new Date(until.getUTCFullYear(), until.getUTCMonth(), until.getUTCDate()))}`,
      goal.status !== "active" && goal.status,
    )
  })

  const habits = rows.habits.map((habit) => {
    // The phone's data come with the stats, without the check-ins that those are made of.
    // The web's are the other way round.
    const stats: HabitStats = habit.stats ?? habitStatsAt(clock, habit as Habit)
    return item(
      habit,
      habit.goalType === "amount"
        ? `${stats.todayAmount ?? 0} of ${habit.targetAmount ?? 1} ${habit.unit ?? ""}`.trim() + " today"
        : stats.todayDone ? "done today" : "not yet today",
      habit.frequencyType === "weekly" && `${stats.weeklyProgress ?? 0} of ${habit.weeklyTarget} this week`,
      `streak ${stats.currentStreak} ${stats.streakUnit}${stats.currentStreak === 1 ? "" : "s"}`,
      `${stats.monthlyRate}% this month`,
    )
  })

  const reminders = rows.reminders.map((reminder) => ({
    line: `${shortened(reminder.task?.title ?? "A task")} | ${format(clock.at(new Date(reminder.triggerAt)), "EEE yyyy-MM-dd HH:mm")}`,
    words: "",
  }))

  const kinds: Record<string, Item[]> = { "open tasks": open, "finished tasks": finished, goals, habits }
  const day = `Today is ${format(clock.now, "EEEE, MMMM d, yyyy")} (${today}).`
  const due = section("REMINDERS THAT ARE DUE", reminders, ROOM.reminders, "more in the app")
  return {
    text: [
      day,
      section("OPEN TASKS", open, ROOM.tasks),
      section("FINISHED TODAY", finished.filter((task) => task.today), ROOM.finished),
      section("GOALS", goals, ROOM.goals),
      section("HABITS", habits, ROOM.habits),
      due,
    ].join("\n\n"),

    /** For when there is no room for all of that. */
    without: [day, 'There is no room for the tasks, goals and habits now. They are there to "look" up.', due].join("\n\n"),

    /**
     * The first of a list, or of those that have all of these words in them. It has to be
     * enough by itself: `text` may have made way for it. For the model, which may send anything.
     */
    look({ what, search }: { what?: unknown; search?: unknown }): string {
      const kind = typeof what === "string" && Object.keys(kinds).includes(what) ? what : "open tasks"
      const words = typeof search === "string" ? search.toLowerCase().split(/\s+/).filter(Boolean) : []
      const found = kinds[kind].filter((item) => words.every((word) => item.words.includes(word)))
      return section(kind.toUpperCase() + (words.length ? ` WITH "${words.join(" ")}"` : ""), found, ROOM.look)
    },

    /**
     * The id that a short one stands for. What does not stand for any stays as it is, and is
     * not found. What is no text is no ID: to the database an object is a filter.
     */
    idOf: (said: unknown): string =>
      typeof said === "string" ? (whole.get(said.replace(/[[\]\s]/g, "")) ?? said) : "",

    nameOf: (id: string): string | undefined => titles.get(id),
  }
}
