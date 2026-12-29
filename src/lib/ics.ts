import { addDays, addMonths, addWeeks, addYears, differenceInCalendarWeeks } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import { computeNextOccurrence, MOST_TIMES, type Occurrence, type RecurrenceLike } from "@/lib/recurrence"

/** The calendar file (RFC 5545) of the tasks with a date: titles and days, no notes. */

export interface CalendarTask {
  id: string
  title: string
  dueDate: Date | null
  updatedAt: Date
  recurrence?: RecurrenceLike | null
}

export function buildCalendar(tasks: CalendarTask[], origin: string): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FocusFlow//FocusFlow//EN",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:FocusFlow",
    ...tasks.flatMap((task) => (task.dueDate ? eventsOf(task, task.dueDate, origin) : [])),
    "END:VCALENDAR",
  ]
  return lines.map((line) => `${fold(line)}\r\n`).join("")
}

function eventsOf(task: CalendarTask, due: Date, origin: string): string[] {
  const { single, series } = datesOf(task.recurrence, due)
  const changed = stamp(task.updatedAt)
  const event = (uid: string, date: Date, rrule?: string) => [
    "BEGIN:VEVENT",
    `UID:${uid}@focusflow`,
    `DTSTAMP:${changed}`,
    `LAST-MODIFIED:${changed}`,
    `DTSTART;VALUE=DATE:${day(date)}`,
    `DTEND;VALUE=DATE:${day(addDays(date, 1))}`,
    ...(rrule ? [`RRULE:${rrule}`] : []),
    `SUMMARY:${text(task.title)}`,
    `URL:${origin}/today?task=${encodeURIComponent(task.id)}`,
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
  ]
  return [
    ...single.flatMap((date, i) => event(i ? `${task.id}-${day(date)}` : task.id, date)),
    ...(series ? event(single.length ? `${task.id}-series` : task.id, series.start, series.rrule) : []),
  ]
}

/** Enough to see where a repeat without an anchor ends up: four years of months. */
const LOOK_AHEAD = 49

/**
 * The days of a task, as the app will give them to it (lib/recurrence.ts): those that
 * stand alone, and then those that an RRULE can say.
 *
 * An RRULE has one pattern from its first day on. The date of a task need not fit that
 * of its rule: it can be put on another day in a list, which leaves the rule alone.
 */
function datesOf(
  rule: RecurrenceLike | null | undefined,
  due: Date,
): { single: Date[]; series?: { start: Date; rrule: string } } {
  if (!rule || rule.anchorMode === "completion") return { single: [due] }

  const dates = [due]
  let at: Occurrence | null = { date: due, number: rule.completedCount ?? 0 }
  let first = 0 // the number of the occurrence after `due`
  // With a count it ends by itself, and the RRULE is to know how many there are.
  const most = rule.count == null ? LOOK_AHEAD : MOST_TIMES
  while (dates.length < most && (at = computeNextOccurrence({ ...rule, completedCount: at.number }, at.date))) {
    first ||= at.number
    dates.push(at.date)
  }

  const from = dates.length > 1 ? startOfPattern(rule, dates, first) : 0
  if (dates.length - from < 2) return { single: dates }
  return { single: dates.slice(0, from), series: { start: dates[from], rrule: rruleOf(rule, dates, from) } }
}

/** The index of the first of `dates` from which on they follow one pattern. */
function startOfPattern(rule: RecurrenceLike, dates: Date[], first: number): number {
  const [due] = dates
  const interval = rule.interval || 1
  const anchor = rule.anchorDate ? new Date(rule.anchorDate) : null
  if (rule.freq === "weekly" && rule.byWeekday?.length) {
    return rule.byWeekday.includes(due.getDay()) && differenceInCalendarWeeks(due, anchor ?? due) % interval === 0 ? 0 : 1
  }
  if (rule.freq === "daily" && interval === 1) return 0
  if (anchor) {
    const add = { daily: addDays, weekly: addWeeks, monthly: addMonths, yearly: addYears }[rule.freq as "daily"]
    return localDayKey(add(anchor, interval * (first - 1))) === localDayKey(due) ? 0 : 1
  }
  // Without an anchor each is counted from the one before, and a 31st that was once
  // cut short stays short.
  if (rule.freq !== "monthly" && rule.freq !== "yearly") return 0
  const last = dates[dates.length - 1].getDate()
  return dates.findIndex((date) => date.getDate() === last)
}

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]

function rruleOf(rule: RecurrenceLike, dates: Date[], from: number): string {
  const parts = [`FREQ=${rule.freq.toUpperCase()}`]
  if ((rule.interval ?? 1) > 1) parts.push(`INTERVAL=${rule.interval}`)

  // The app takes the last day of a month that is too short. RRULE leaves it out.
  const anchor = rule.anchorDate ? new Date(rule.anchorDate) : dates[from]
  const date = anchor.getDate()
  if (rule.freq === "weekly" && rule.byWeekday?.length) {
    parts.push(`BYDAY=${[...rule.byWeekday].sort().map((d) => DAYS[d]).join(",")}`, "WKST=SU")
  } else if (rule.freq === "monthly" && date > 28) {
    parts.push(date === 31 ? "BYMONTHDAY=-1" : `BYMONTHDAY=${date === 30 ? "28,29,30" : "28,29"};BYSETPOS=-1`)
  } else if (rule.freq === "yearly" && anchor.getMonth() === 1 && date === 29) {
    parts.push("BYMONTH=2;BYMONTHDAY=-1")
  }

  if (rule.count != null) parts.push(`COUNT=${dates.length - from}`)
  else if (rule.until) parts.push(`UNTIL=${day(new Date(rule.until))}`)
  return parts.join(";")
}

const day = (date: Date) => localDayKey(date).replaceAll("-", "")
const stamp = (moment: Date) => moment.toISOString().replace(/[-:]|\.\d{3}/g, "")

const text = (value: string) =>
  value
    .replace(/[\\;,]/g, "\\$&")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")

/** A line has at most 75 octets; what is more goes on the next, after a space. */
function fold(line: string): string {
  let folded = ""
  let octets = 0
  for (const character of line) {
    const size = Buffer.byteLength(character)
    if (octets + size > 75) {
      folded += "\r\n "
      octets = 1
    }
    folded += character
    octets += size
  }
  return folded
}
