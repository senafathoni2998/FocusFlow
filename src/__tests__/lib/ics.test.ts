/**
 * @jest-environment node
 */
/** The calendar file: its form (RFC 5545), and that a repeat in it says what lib/recurrence.ts does. */
import { addDays, addMonths, addWeeks, addYears } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import { buildCalendar, type CalendarTask } from "@/lib/ics"
import { computeNextOccurrence, type Occurrence, type RecurrenceLike } from "@/lib/recurrence"

const day = (key: string) => new Date(`${key}T00:00`)
const task = (due: string, recurrence: RecurrenceLike | null = null, given: Partial<CalendarTask> = {}): CalendarTask => ({
  id: "t1", title: "Rent", dueDate: day(due), updatedAt: new Date("2026-12-28T09:05:07.123Z"), recurrence, ...given,
})
const calendar = (...tasks: CalendarTask[]) => buildCalendar(tasks, "https://flow.example")
const unfolded = (ics: string) => ics.replace(/\r\n /g, "")

interface Event { uid: string; start: string; rrule?: string; lines: string[] }
const eventsOf = (ics: string): Event[] =>
  unfolded(ics).split("BEGIN:VEVENT\r\n").slice(1).map((block) => {
    const lines = block.split("END:VEVENT")[0].split("\r\n").filter(Boolean)
    const value = (name: string) => lines.find((l) => l.startsWith(name))?.slice(lines.find((l) => l.startsWith(name))!.indexOf(":") + 1)
    return { uid: value("UID")!, start: value("DTSTART")!, rrule: value("RRULE"), lines }
  })

/** The days of an event up to `horizon`, for the rules that are written here and no others. */
function expand({ start, rrule }: Event, horizon: Date): string[] {
  const from = day(`${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6)}`)
  if (!rrule) return from > horizon ? [] : [localDayKey(from)]
  const rule = Object.fromEntries(rrule.split(";").map((part) => part.split("=")))
  const known = ["FREQ", "INTERVAL", "BYDAY", "WKST", "BYMONTH", "BYMONTHDAY", "BYSETPOS", "COUNT", "UNTIL"]
  for (const key of Object.keys(rule)) if (!known.includes(key)) throw new Error(`unknown ${key}`)
  if (rule.COUNT && rule.UNTIL) throw new Error("COUNT and UNTIL")
  const interval = Number(rule.INTERVAL ?? 1)
  const until = rule.UNTIL && `${rule.UNTIL.slice(0, 4)}-${rule.UNTIL.slice(4, 6)}-${rule.UNTIL.slice(6)}`
  const monthDays: number[] | undefined = rule.BYMONTHDAY?.split(",").map(Number)

  /** The dates of one month that BYMONTHDAY names; a month without that day has none. */
  const inMonth = (year: number, month: number) => {
    const length = new Date(year, month + 1, 0).getDate()
    const found = (monthDays ?? [from.getDate()])
      .map((d) => (d < 0 ? length + 1 + d : d))
      .filter((d) => d <= length)
      .sort((a, b) => a - b)
    const picked = rule.BYSETPOS === "-1" ? found.slice(-1) : found
    return picked.map((d) => new Date(year, month, d))
  }
  const period = (n: number): Date[] => {
    const step = n * interval
    if (rule.FREQ === "DAILY") return [addDays(from, step)]
    if (rule.FREQ === "WEEKLY") {
      if (!rule.BYDAY) return [addWeeks(from, step)]
      if (rule.WKST !== "SU") throw new Error("WKST")
      const sunday = addDays(from, step * 7 - from.getDay())
      return rule.BYDAY.split(",").map((d: string) => addDays(sunday, ["SU", "MO", "TU", "WE", "TH", "FR", "SA"].indexOf(d))).sort((a: Date, b: Date) => +a - +b)
    }
    if (rule.FREQ === "MONTHLY") {
      const month = addMonths(new Date(from.getFullYear(), from.getMonth(), 1), step)
      return inMonth(month.getFullYear(), month.getMonth())
    }
    const year = addYears(from, step).getFullYear()
    return inMonth(year, rule.BYMONTH ? Number(rule.BYMONTH) - 1 : from.getMonth())
  }

  const dates: string[] = []
  for (let n = 0; n < 5000; n++) {
    for (const date of period(n)) {
      const key = localDayKey(date)
      if (date < from) continue
      if (date > horizon || (until && key > until)) return dates
      dates.push(key)
      if (dates.length === Number(rule.COUNT)) return dates
    }
  }
  return dates
}

const daysInCalendar = (t: CalendarTask, horizon: Date) =>
  eventsOf(calendar(t)).flatMap((e) => expand(e, horizon)).sort()
function daysInApp(t: CalendarTask, horizon: Date): string[] {
  const days = [localDayKey(t.dueDate!)]
  const rule = t.recurrence
  if (!rule || rule.anchorMode === "completion") return days
  let at: Occurrence | null = { date: t.dueDate!, number: rule.completedCount ?? 0 }
  while ((at = computeNextOccurrence({ ...rule, completedCount: at.number }, at.date)) && at.date <= horizon) {
    days.push(localDayKey(at.date))
  }
  return days
}

describe("the file", () => {
  it("is a calendar called FocusFlow, with CRLF after every line", () => {
    const ics = calendar()
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:")).toBe(true)
    expect(ics).toContain("\r\nX-WR-CALNAME:FocusFlow\r\n")
    expect(ics.endsWith("\r\nEND:VCALENDAR\r\n")).toBe(true)
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/)
  })

  it("has a task as an all-day event that takes no time", () => {
    const [event] = eventsOf(calendar(task("2026-12-31")))
    expect(event.lines).toEqual([
      "UID:t1@focusflow",
      "DTSTAMP:20261228T090507Z",
      "LAST-MODIFIED:20261228T090507Z",
      "DTSTART;VALUE=DATE:20261231",
      "DTEND;VALUE=DATE:20270101",
      "SUMMARY:Rent",
      "URL:https://flow.example/today?task=t1",
      "TRANSP:TRANSPARENT",
    ])
  })

  it("escapes what would end a value, and newlines", () => {
    const ics = calendar(task("2026-12-31", null, { title: "a,b;c\\d\ne\r\nf\rg\u0000h" }))
    expect(unfolded(ics)).toContain("\r\nSUMMARY:a\\,b\\;c\\\\d\\ne\\nf\\ngh\r\n")
  })

  it("folds at 75 octets without cutting a character", () => {
    for (const title of ["x".repeat(400), "é".repeat(200), "a" + "€".repeat(100), "ab" + "😀".repeat(100)]) {
      const ics = calendar(task("2026-12-31", null, { title }))
      for (const line of ics.split("\r\n")) {
        expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
        expect(Buffer.from(line).toString()).toBe(line) // no half of a surrogate pair
        expect(line).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/)
      }
      expect(unfolded(ics)).toContain(`SUMMARY:${title}\r\n`)
    }
  })

  it("fills a line up to the 75th octet", () => {
    const line = calendar(task("2026-12-31", null, { title: "x".repeat(200) })).split("\r\n").find((l) => l.startsWith("SUMMARY"))!
    expect(line).toHaveLength(75)
  })
})

const series = (anchor: string | null, freq: string, more: Partial<RecurrenceLike> = {}): RecurrenceLike => ({
  freq, interval: 1, byWeekday: [], anchorMode: "due", anchorDate: anchor && day(anchor), until: null, count: null, completedCount: 0, ...more,
})
const rrules = (t: CalendarTask) => eventsOf(calendar(t)).map((e) => e.rrule)

describe("a task that repeats", () => {
  it.each([
    ["daily", task("2026-12-28", series("2026-12-28", "daily")), "FREQ=DAILY"],
    ["every 3 days", task("2026-12-28", series("2026-12-28", "daily", { interval: 3 })), "FREQ=DAILY;INTERVAL=3"],
    ["on days of the week", task("2026-12-28", series("2026-12-28", "weekly", { interval: 2, byWeekday: [4, 1] })), "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;WKST=SU"],
    ["monthly", task("2026-12-15", series("2026-12-15", "monthly")), "FREQ=MONTHLY"],
    ["on the 31st", task("2026-12-31", series("2026-12-31", "monthly")), "FREQ=MONTHLY;BYMONTHDAY=-1"],
    ["on the 30th", task("2026-12-30", series("2026-12-30", "monthly")), "FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1"],
    ["on the 29th", task("2026-12-29", series("2026-12-29", "monthly")), "FREQ=MONTHLY;BYMONTHDAY=28,29;BYSETPOS=-1"],
    ["yearly", task("2026-03-01", series("2026-03-01", "yearly")), "FREQ=YEARLY"],
    ["on Feb 29", task("2028-02-29", series("2028-02-29", "yearly")), "FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1"],
    ["until a day", task("2026-12-28", series("2026-12-28", "daily", { until: day("2027-01-03") })), "FREQ=DAILY;UNTIL=20270103"],
    ["a number of times", task("2027-01-25", series("2026-12-28", "weekly", { count: 10, completedCount: 4 })), "FREQ=WEEKLY;COUNT=6"],
  ])("%s", (_name, t, rrule) => {
    expect(rrules(t)).toEqual([rrule])
    const horizon = day("2036-12-31")
    expect(daysInCalendar(t, horizon)).toEqual(daysInApp(t, horizon))
  })

  it("has only its next date when it counts from completion", () => {
    expect(rrules(task("2026-12-28", series("2026-12-28", "daily", { anchorMode: "completion" })))).toEqual([undefined])
  })

  it("is one event when nothing comes after it", () => {
    for (const rule of [
      series("2026-12-28", "daily", { count: 3, completedCount: 2 }),
      series("2026-12-28", "weekly", { until: day("2027-01-03") }),
      series("2026-12-28", "sometimes"),
    ]) {
      expect(rrules(task("2026-12-28", rule))).toEqual([undefined])
    }
  })

  it("keeps the day it was put off to apart from the days that follow", () => {
    const t = task("2026-12-30", series("2026-12-28", "weekly")) // a Monday, put off to Wednesday
    expect(eventsOf(calendar(t)).map((e) => [e.uid, e.start, e.rrule])).toEqual([
      ["t1@focusflow", "20261230", undefined],
      ["t1-series@focusflow", "20270104", "FREQ=WEEKLY"],
    ])
  })

  it("says what the app will do, whatever the rule and wherever the date was put", () => {
    const anchors = ["2026-12-28", "2027-01-29", "2027-01-30", "2027-01-31", "2028-02-29", "2027-03-13"]
    const rules: [string, Partial<RecurrenceLike>][] = []
    for (const interval of [1, 2, 12]) {
      for (const freq of ["daily", "weekly", "monthly", "yearly"]) rules.push([freq, { interval }])
      for (const byWeekday of [[0], [1, 3, 5], [0, 6]]) rules.push(["weekly", { interval, byWeekday }])
    }
    let checked = 0
    for (const anchor of anchors) {
      for (const [freq, more] of rules) {
        for (const end of [{}, { count: 9 }, { until: addMonths(day(anchor), 17) }]) {
          const rule = series(anchor, freq, { ...more, ...end })
          // Where it has got to after being finished a few times.
          let due = day(anchor)
          for (const done of [0, 4]) {
            while (rule.completedCount! < done) {
              const next = computeNextOccurrence(rule, due)
              if (!next) break
              due = next.date
              rule.completedCount = next.number
            }
            // And moved in the list, which leaves the rule alone (moveTasks).
            for (const moved of [0, 2, -2, 45]) {
              for (const anchored of [true, false]) {
                const t = task(localDayKey(addDays(due, moved)), { ...rule, anchorDate: anchored ? rule.anchorDate : null })
                const to = addMonths(t.dueDate!, freq === "yearly" || more.interval === 12 ? 110 : 16)
                expect({ anchor, freq, ...more, ...end, done, moved, anchored, days: daysInCalendar(t, to) })
                  .toEqual({ anchor, freq, ...more, ...end, done, moved, anchored, days: daysInApp(t, to) })
                checked++
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(5000)
  }, 60_000)
})

describe("a series that is as long as can be", () => {
  // Whoever has the link can ask for this, and everybody else waits for as long as it takes.
  it.each([
    ["with a count that nobody typed", { freq: "daily", count: 3_000_000 }, "FREQ=DAILY;COUNT=999"],
    ["with most of its weeks left out", { freq: "weekly", interval: 99, byWeekday: [2], count: 999 }, "FREQ=WEEKLY;INTERVAL=99;BYDAY=TU;WKST=SU;COUNT=999"],
  ])("is written in no time: %s", (_, rule, rrule) => {
    const long = task("2026-12-29", { completedCount: 0, anchorDate: day("2026-12-29"), ...rule })
    const from = performance.now()
    expect(eventsOf(calendar(long))).toMatchObject([{ start: "20261229", rrule }])
    expect(performance.now() - from).toBeLessThan(300)
  })
})
