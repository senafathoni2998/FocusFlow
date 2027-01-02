import { addDays, addWeeks, addMonths, addYears, differenceInCalendarDays, differenceInCalendarWeeks, isAfter, startOfDay, subHours } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import type { RecurrenceSummary } from "@/types/task"

/**
 * Pure recurrence engine. A recurring task rolls the SAME row forward to the
 * date returned here on completion; null means the rule is exhausted.
 */

export type RecurrenceFreq = "daily" | "weekly" | "monthly" | "yearly"

export const RECURRENCE_FREQS: RecurrenceFreq[] = ["daily", "weekly", "monthly", "yearly"]

export const RECURRENCE_LABELS: Record<RecurrenceFreq, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
}

export function isRecurrenceFreq(v: string | null | undefined): v is RecurrenceFreq {
  return v != null && (RECURRENCE_FREQS as string[]).includes(v)
}

const UNITS: Record<RecurrenceFreq, string> = { daily: "day", weekly: "week", monthly: "month", yearly: "year" }

/** "2 weeks", "day" */
export const unitOf = (freq: RecurrenceFreq, n: number) => `${UNITS[freq]}${n === 1 ? "" : "s"}`

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** "Weekly", "Tue, Thu", "Every 2 weeks: Mon" */
export function recurrenceLabel({ freq, interval = 1, byWeekday = [] }: RecurrenceSummary): string {
  if (!isRecurrenceFreq(freq)) return "Repeats"
  const every = interval > 1 ? `Every ${interval} ${unitOf(freq, interval)}` : RECURRENCE_LABELS[freq]
  if (freq !== "weekly" || byWeekday.length === 0) return every
  const days = [...byWeekday].sort()
  const named = days.join() === "1,2,3,4,5" ? "Weekdays" : days.map((d) => WEEKDAYS[d].slice(0, 3)).join(", ")
  return interval > 1 ? `${every}: ${named}` : named
}

/** What can be set about how a task repeats. The rest of a rule is where it has got to. */
export interface Repeat {
  freq: RecurrenceFreq
  interval: number
  /** 0-6, Sunday first. Weekly only; none: on the weekday of the date. */
  byWeekday: number[]
  /** Counted from the date, or from the day it is finished. */
  anchorMode: "due" | "completion"
  /** The last day, as yyyy-MM-dd. */
  until: string | null
  /** How many more times, this one included. */
  times: number | null
}

/**
 * As many times as can be typed. No series is followed further than that either: whatever
 * a rule says, there is an end to the work it can make for the server.
 */
export const MOST_TIMES = 999

export const simply = (freq: RecurrenceFreq): Repeat => ({
  freq, interval: 1, byWeekday: [], anchorMode: "due", until: null, times: null,
})

/** Of a rule as it comes to a browser. */
export function repeatOf(rule: RecurrenceSummary | null | undefined): Repeat | null {
  if (!rule || !isRecurrenceFreq(rule.freq)) return null
  return {
    freq: rule.freq,
    interval: rule.interval ?? 1,
    byWeekday: rule.byWeekday ?? [],
    anchorMode: rule.anchorMode === "completion" ? "completion" : "due",
    until: rule.until ? localDayKey(new Date(rule.until)) : null,
    times: rule.count != null ? Math.max(1, rule.count - (rule.completedCount ?? 0)) : null,
  }
}

/** The first of these days of the week from `day` on. */
export function firstDayOf(byWeekday: number[], day: string): string {
  const date = new Date(`${day}T00:00`)
  for (let i = 0; i < 7; i++) {
    const other = addDays(date, i)
    if (byWeekday.includes(other.getDay())) return localDayKey(other)
  }
  return day
}

/** The day for what repeats like this: `day` or the next that fits, or else today. */
export function dayFor({ byWeekday }: Repeat, day: string): string {
  const from = day || localDayKey(new Date())
  return byWeekday.length ? firstDayOf(byWeekday, from) : from
}

export interface RecurrenceLike {
  freq: string
  interval?: number
  byWeekday?: number[]
  anchorMode?: string
  /** First occurrence's date; anchors all but the daily rolls (see below). */
  anchorDate?: Date | string | null
  until?: Date | string | null
  count?: number | null
  completedCount?: number
}

export interface Occurrence {
  date: Date
  /** Which one it is, from the anchor on: the `completedCount` of the rule that has got there. */
  number: number
}

/** The most days that one of each can take. */
const LONGEST: Record<string, number> = { daily: 1, weekly: 7, monthly: 31, yearly: 366 }

/**
 * The next occurrence strictly after `from`, or null when exhausted (the count
 * limit is reached, or the next date would be past `until`).
 *
 * All but those of every day on a fixed schedule (anchorMode !== "completion") are
 * computed from the ORIGINAL anchor as `anchor + interval*N`, where N is the
 * occurrence number being produced. That way a short month (Feb for a "31st" task)
 * clamps for that month but the next long month recovers to the 31st — instead of
 * the clamp compounding when the already-clamped `from` is fed back in.
 *
 * It also keeps a series where it was when one of its tasks was done on another day:
 * a Monday that was put off to Wednesday (moveTasks) is followed by a Monday.
 *
 * With `today`, a daily one that is late goes on after it. The days that were missed are
 * over, and were to be ticked off one by one. A rent that was missed is still to be paid.
 */
export function computeNextOccurrence(rule: RecurrenceLike, from: Date, today?: Date): Occurrence | null {
  // count = total occurrences; this completion makes it completedCount + 1.
  if (rule.count != null && (rule.completedCount ?? 0) + 1 >= rule.count) return null

  const interval = rule.interval && rule.interval > 0 ? rule.interval : 1
  const useAnchor = rule.anchorMode !== "completion" && rule.anchorDate != null
  let number = (rule.completedCount ?? 0) + 1

  const anchor = useAnchor ? new Date(rule.anchorDate!) : from
  const inSeries = (add: (date: Date, amount: number) => Date, after = from) => {
    if (!useAnchor) return add(after, interval)
    let date: Date
    while ((date = add(anchor, interval * number)) <= after) {
      // Put off past the next one. By centuries, if the year was mistyped: as many at once
      // as are over for certain.
      number += Math.max(1, Math.floor(differenceInCalendarDays(after, date) / (interval * LONGEST[rule.freq])))
    }
    return date
  }

  let next: Date
  switch (rule.freq) {
    case "daily": {
      const after = today && today > from ? today : from
      next = interval === 1 ? addDays(after, 1) : inSeries(addDays, after)
      break
    }
    case "weekly":
      next =
        rule.byWeekday && rule.byWeekday.length > 0
          ? nextWeekday(from, rule.byWeekday, interval, anchor)
          : inSeries(addWeeks)
      break
    case "monthly":
      next = inSeries(addMonths)
      break
    case "yearly":
      next = inSeries(addYears)
      break
    default:
      return null
  }

  if (rule.until && isAfter(next, new Date(rule.until))) return null
  return { date: next, number }
}

/** The day that something finished now is done on: at one at night the one that is just over. */
export const dayDone = (now: Date) => startOfDay(subHours(now, 4))

/**
 * The dates after `from` on which it will be due, up to `until`: the first MOST_TIMES.
 * One that is late at `today` goes on as if it were done then, as completeTask has it.
 * With `since`, only those from that day on, and it does not go through all before them.
 */
export function laterOccurrences(rule: RecurrenceLike, from: Date, until: Date, today?: Date, since = from): Date[] {
  const dates: Date[] = []
  const done = rule.anchorMode === "completion" && today && today > from ? today : from
  let at: Occurrence | null = passedOver(rule, { date: done, number: rule.completedCount ?? 0 }, since)
  for (
    let times = 0;
    times < MOST_TIMES &&
    (at = computeNextOccurrence({ ...rule, completedCount: at.number }, at.date, today)) &&
    at.date <= until;
    times++
  ) {
    if (at.date >= since) dates.push(at.date)
  }
  return dates
}

/**
 * Where a series is after all the rounds that are over for certain before `since`, less one.
 * On every day of the week since 1900 that took a thousand steps for each task, and did not
 * get there.
 */
function passedOver(rule: RecurrenceLike, { date, number }: Occurrence, since: Date): Occurrence {
  const round = (rule.interval && rule.interval > 0 ? rule.interval : 1) * LONGEST[rule.freq]
  const over = (from: Date) => Math.max(0, Math.floor(differenceInCalendarDays(since, from) / round) - 1)
  if (rule.freq === "weekly" && rule.byWeekday?.length) {
    // Whole weeks leave the day of the week, and which weeks count, as they were.
    const rounds = over(date)
    return { date: addDays(date, rounds * round), number: number + rounds * rule.byWeekday.length }
  }
  // A daily one goes on after today by itself, and the days that were missed do not count.
  if (rule.freq === "daily" || rule.anchorMode === "completion" || rule.anchorDate == null) return { date, number }
  // The others go by their number, from the first one on.
  return { date, number: Math.max(number, over(new Date(rule.anchorDate))) }
}

/**
 * Reminder rewrites for a recurring task that just rolled to its next occurrence.
 *
 * `Reminder.triggerAt` is an absolute instant and `dispatchedAt` is stamped once a
 * reminder has been surfaced. Rolling the task forward without touching them left
 * every reminder pinned to the occurrence that already passed AND already marked
 * dispatched, so a repeating task's reminders fired exactly once and then never
 * again for the life of the series.
 *
 * Each reminder keeps its offset relative to the task's date, so "20 minutes before
 * due" stays 20 minutes before due on the next occurrence. One that was put off
 * (snoozedFrom) goes by the time it had before that.
 *
 * @param previousRef the date the reminders were set relative to (the old dueDate,
 *                    falling back to startDate); null when the task had neither, in
 *                    which case there is no meaningful shift and reminders are left
 *                    alone.
 */
export function shiftedReminders(
  reminders: { id: string; triggerAt: Date | string; snoozedFrom?: Date | string | null }[] | null | undefined,
  previousRef: Date | null | undefined,
  next: Date,
): { id: string; triggerAt: Date }[] {
  if (!previousRef || !reminders?.length) return []
  const shiftMs = next.getTime() - new Date(previousRef).getTime()
  if (shiftMs === 0) return []
  return reminders.map((r) => ({
    id: r.id,
    triggerAt: new Date(new Date(r.snoozedFrom ?? r.triggerAt).getTime() + shiftMs),
  }))
}

/**
 * The next calendar day strictly after `from` whose weekday is in the set, in every
 * `interval`th week from that of `first` on. A week begins on Sunday, as in the calendar.
 */
function nextWeekday(from: Date, weekdays: number[], interval: number, first: Date): Date {
  const today = from.getDay()
  // How many weeks ago the last one that counts was: 0 when it is this one.
  const past = ((differenceInCalendarWeeks(from, first) % interval) + interval) % interval
  const left = past === 0 ? weekdays.filter((d) => d > today) : []
  return left.length > 0
    ? addDays(from, Math.min(...left) - today)
    : addDays(from, 7 * (interval - past) - today + Math.min(...weekdays))
}
