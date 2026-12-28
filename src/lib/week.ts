import { addDays, format } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import type { Move } from "@/lib/moves"
import { applySort } from "@/lib/taskFilters"
import { startsLater } from "@/lib/today"
import type { Task } from "@/types/task"

/**
 * A week as time: what is planned on each day, and what there is room for. A day goes
 * by its name here, such as "2026-12-28", as in today.ts.
 */

export interface WeekTask extends Task {
  /** Of a repeating task: the days after its own on which it will be due. */
  later?: string[]
}

export interface PlannedDay {
  day: string
  tasks: WeekTask[]
  /** Repeating tasks that will be due again on this day. */
  again: WeekTask[]
  /** What all of those take, as far as anybody has said. */
  minutes: number
  /** What there is time for. */
  room: number
}

export interface Week {
  days: PlannedDay[]
  /** Tasks without a day. */
  waiting: WeekTask[]
}

const midnight = (day: string) => new Date(`${day}T00:00`)
const sum = (tasks: Task[]) => tasks.reduce((all, t) => all + (timeLeft(t) ?? 0), 0)

/** Minutes that it still takes. Null: nobody has said. */
export function timeLeft(task: Task): number | null {
  if (task.timeEstimateMin == null) return null
  // The time spent on a repeating task is that of all the times before.
  return task.recurrence ? task.timeEstimateMin : Math.max(0, task.timeEstimateMin - (task.actualMin ?? 0))
}

/** Between these hours there is time for tasks. */
const [MORNING, NIGHT] = [8, 22]

/**
 * How much of the `minutes` for a day is left of today, after `done` of them. A guess:
 * whoever has four hours a day for tasks does not have them any more at nine at night.
 */
export function leftToday(minutes: number, now: Date, done: number): number {
  const hour = now.getHours() + now.getMinutes() / 60
  const share = Math.min(1, Math.max(0, (NIGHT - hour) / (NIGHT - MORNING)))
  return Math.max(0, Math.ceil(Math.min(minutes - done, minutes * share) / 15) * 15)
}

interface WeekOptions {
  /** The first day of it, and the day it is. */
  from: string
  today: string
  tasks: WeekTask[]
  /** Minutes for tasks on each day of the week, Sunday first. */
  dayMinutes: number[]
  leftToday: number
}

export function planWeek({ from, today, tasks, dayMinutes, leftToday }: WeekOptions): Week {
  const open = applySort(applySort(tasks, "manual"), "priority") as WeekTask[]
  const dayOf = (task: Task) => {
    const day = localDayKey(new Date(task.dueDate!))
    return day < today ? today : day // late: it is today that it has to be done
  }
  const dated = open.filter((t) => t.dueDate)

  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(midnight(from), i)
    const day = localDayKey(date)
    const own = dated.filter((t) => dayOf(t) === day)
    const again = dated.filter((t) => t.later?.includes(day) && dayOf(t) < day)
    return {
      day,
      tasks: own,
      again,
      minutes: sum(own) + sum(again),
      room: day === today ? leftToday : dayMinutes[date.getDay()],
    }
  })
  return { days, waiting: open.filter((t) => !t.dueDate) }
}

/** Somebody put it on that day for a reason, as far as can be told. */
const stays = (task: Task) =>
  !!task.recurrence || task.priority === "high" || task.status === "in-progress" || !!task.reminders?.length

/**
 * What to move so that every day has room for what is on it: from a day that is too
 * full what matters least, to the next one where it fits. Then whatever has no day
 * gets one, what matters most first.
 */
export function arrange({ days, waiting }: Week): Move[] {
  const free = days.map((d) => d.room - d.minutes)
  const moves: Move[] = []

  /** To the first day from `first` on that has room for it, and on which it can start. */
  const place = (task: Task, first: number) => {
    const minutes = timeLeft(task)
    const at = minutes
      ? free.findIndex((room, i) => i >= first && room >= minutes && !startsLater(task, days[i].day))
      : -1
    if (at < 0) return false
    free[at] -= minutes!
    moves.push({ task, to: days[at].day })
    return true
  }

  days.forEach((day, i) => {
    // They are in the order of priority. Of the same one the longest goes first.
    const rank = (t: Task) => ["none", "low", "medium", "high"].indexOf(t.priority)
    const movable = day.tasks
      .filter((t) => !stays(t))
      .sort((a, b) => rank(a) - rank(b) || (timeLeft(b) ?? 0) - (timeLeft(a) ?? 0))
    for (const task of movable) {
      if (free[i] >= 0) break
      if (place(task, i + 1)) free[i] += timeLeft(task)!
    }
  })
  for (const task of waiting) place(task, 0)
  return moves
}

/** The first day of the week that is `weeks` after this one. */
export const weekFrom = (today: string, weeks: number) => localDayKey(addDays(midnight(today), 7 * weeks))

/** "Dec 28 to Jan 3" */
export const range = (days: PlannedDay[]) =>
  `${format(midnight(days[0].day), "MMM d")} to ${format(midnight(days[6].day), "MMM d")}`
