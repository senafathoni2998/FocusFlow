import { addDays, addMinutes, addMonths, addWeeks, addYears, format, nextDay, startOfDay, startOfMonth, type Day } from "date-fns"
import type { RecurrenceFreq } from "@/lib/recurrence"

/**
 * Reads a line such as "Pay rent tomorrow 9am 45m #home !high ~Side projects", in
 * English and in Indonesian, at once and without the AI. What it can't resolve about a
 * DATE is left for that: `hasDateHint` says when it is worth asking.
 *
 * Only what is UNAMBIGUOUS is taken out of the title. "sun cream", "John 3:16" and "next
 * friday" stay as they were typed.
 *
 * The app on the phone has the same one in Dart. What both are to understand is in
 * src/__tests__/lib/quickAdd.cases.json.
 */

export type ParsedPriority = "none" | "low" | "medium" | "high"

export interface ParsedQuickAdd {
  title: string
  tags: string[]
  priority?: ParsedPriority
  /** Local YYYY-MM-DD, only when the line names a date, or a time that implies one. */
  dueDate?: string
  matchedDate: boolean
  /** "HH:MM", to be reminded at. */
  time?: string
  /** How long it will take. */
  minutes?: number
  repeat?: RecurrenceFreq
  /** Every so many of those, if that is not every one. */
  interval?: number
  /** For "every monday and thursday": 0-6, Sunday first. */
  byWeekday?: number[]
  /** The name of one of the lists that were given. */
  list?: string
}

const DAYS: Record<string, Day> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  ahad: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6,
}
// Not "minggu": that is a week as well, unless it says "hari minggu". And no short forms:
// "sun cream", "SAT scores".
const DAY = Object.keys(DAYS).join("|")
/** But in "every mon, wed and fri" they are clear, and "minggu" is a day there. */
const SHORT_DAYS: Record<string, number> = {
  ...DAYS, minggu: 0,
  sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6,
  sen: 1, sel: 2, rab: 3, kam: 4, jum: 5, sab: 6,
}
const ANY_DAY = Object.keys(SHORT_DAYS).sort((a, b) => b.length - a.length).join("|")

const MONTH_NAMES = [
  "january|januari|jan", "february|februari|feb", "march|maret|mar", "april|apr", "may|mei", "june|juni|jun",
  "july|juli|jul", "august|agustus|aug|agu", "september|sept|sep", "october|oktober|oct|okt",
  "november|nov", "december|desember|dec|des",
]
const MONTH = MONTH_NAMES.join("|")
/** Without "mar", which may be a bar, and "may", which it may be. */
const CLEAR_MONTH = MONTH.split("|").filter((name) => name !== "mar" && name !== "may").join("|")
const monthOf = (name: string) => MONTH_NAMES.findIndex((m) => m.split("|").includes(name.toLowerCase()))

const PRIORITY: Record<string, ParsedPriority> = {
  high: "high", urgent: "high", tinggi: "high", penting: "high",
  medium: "medium", med: "medium", sedang: "medium",
  low: "low", rendah: "low",
  none: "none",
}

const EVERY = "every|each|setiap|tiap"
const SOME: Record<string, number> = { other: 2, two: 2, dua: 2, three: 3, tiga: 3, four: 4, empat: 4 }
const NUMBER = `\\d{1,2}|${Object.keys(SOME).join("|")}`
const SPAN = "days?|weeks?|months?|years?|hari|minggu|bulan|tahun"
const spanOf = (word: string): RecurrenceFreq =>
  /^(day|hari)/i.test(word) ? "daily" : /^(week|minggu)/i.test(word) ? "weekly" : /^(month|bulan)/i.test(word) ? "monthly" : "yearly"

// Largest "in N days/weeks" offset we resolve deterministically — beyond this we
// leave it (a fat-fingered huge N would otherwise overflow to an Invalid Date).
const MAX_IN_DAYS = 3650
/** A task is not planned for longer: "24 hour race". */
const MAX_MINUTES = 12 * 60

const ymd = (d: Date) => format(d, "yyyy-MM-dd")

/** Of a list, for "~sideprojects" to be "Side projects". */
const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

/** A real calendar day, so not 2026-02-30. */
function realDay(y: number, month: number, d: number): Date | null {
  const day = new Date(y, month - 1, d)
  return day.getFullYear() === y && day.getMonth() === month - 1 && day.getDate() === d ? day : null
}

function upcoming(from: Date, day: Day): Date {
  // Today counts if it already is that weekday; otherwise the next occurrence.
  return from.getDay() === day ? from : nextDay(from, day)
}

const PART = "subuh|pagi|siang|sore|malam"
/** What the hours of "every morning" are like. */
const partOf: Record<string, string> = { morning: "pagi", evening: "malam", night: "malam", tonight: "malam" }

/** The hour of the day for "7" and "malam", or null when that makes no sense. */
function hourOf(hour: number, part?: string): number | null {
  if (hour > 23) return null
  if (hour === 0 || hour > 12) return hour
  switch (part?.toLowerCase()) {
    case "am":
      return hour % 12
    case "pm":
      return (hour % 12) + 12
    case "subuh":
      return hour < 7 ? hour : null
    case "pagi":
      return hour < 12 ? hour : null
    case "siang":
      return hour >= 10 ? hour : hour + 12
    case "sore":
      return hour < 12 ? hour + 12 : null
    case "malam":
      return hour === 12 ? null : hour < 5 ? hour : hour + 12
    default:
      return hour < 7 ? hour + 12 : hour // nobody plans for two at night without saying so
  }
}

export function parseQuickAdd(input: string, now: Date = new Date(), lists: string[] = []): ParsedQuickAdd {
  const today = startOfDay(now)
  let text = ` ${input} `

  // 1) Tags: #word (unicode letters/digits/_/-). Collected, deduped, stripped whole
  //    so no fragment (e.g. an accent) leaks into the title. Without any letter it is
  //    a number: "Review PR #123".
  const tags: string[] = []
  text = text.replace(/(?:^|\s)#((?=[\p{N}_-]*\p{L})[\p{L}\p{N}_-]+)/gu, (_, tag: string) => {
    const t = tag.trim()
    if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t)
    return " "
  })

  // 2) Priority: word form (!high) and exclamation shorthand (!!! / !! / !), scanned
  //    positionally so the LAST one the user typed wins regardless of form.
  let priority: ParsedPriority | undefined
  const words = new RegExp(`(?<=\\s)(?:!(${Object.keys(PRIORITY).join("|")})\\b|(!{1,3})(?=\\s))`, "gi")
  text = text.replace(words, (_, word?: string, marks?: string) => {
    priority = word ? PRIORITY[word.toLowerCase()] : (["low", "medium", "high"] as const)[marks!.length - 1]
    return " "
  })

  // 3) A list, if there is one of that name. Otherwise it stays in the title, where it is seen.
  let list: string | undefined
  text = text.replace(/(?<=\s)~([\p{L}\p{N}_-]+)/gu, (all, name: string) => {
    const found = lists.find((l) => plain(l) === plain(name))
    list = found ?? list
    return found ? " " : all
  })

  text = text.replace(/\s+/g, " ")

  /**
   * Cut `pattern` out of the line, unless `read` says that it is not what it looked like.
   * At the OFFSET of the match, not by its text: "Reschedule next Monday meeting to Monday"
   * lost the first of the two.
   */
  const take = (pattern: string, read: (m: RegExpExecArray) => boolean) => {
    const m = new RegExp(pattern, "i").exec(text)
    if (!m || !read(m)) return false
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, " ")
    return true
  }

  let due: Date | undefined
  const on = (day: Date | null) => {
    if (!day) return false
    due = day
    return true
  }
  let time: string | undefined
  /** Of the day: "besok malam jam 8", where the hour alone would be one in the morning. */
  let part: string | undefined
  const during = (word: string) => {
    part = partOf[word.toLowerCase()] ?? (new RegExp(`^(?:${PART})$`, "i").test(word) ? word : part)
    return true
  }
  /** A date, with the part of that day if an hour comes after it. */
  const takeDate = (pattern: string, read: (m: RegExpExecArray) => boolean) =>
    take(`${pattern}(?: (${PART})(?= (?:jam|pukul) ))?`, (m) => read(m) && during(m[m.length - 1] ?? ""))
  let minutes: number | undefined
  let repeat: RecurrenceFreq | undefined
  let interval: number | undefined
  let byWeekday: number[] | undefined
  const every = (freq: RecurrenceFreq, n = 1) => () => {
    repeat = freq
    if (n > 1) interval = n
    return true
  }
  const everyFew = (m: RegExpExecArray) => {
    const n = SOME[m[1].toLowerCase()] ?? Number(m[1])
    return n > 0 && every(spanOf(m[2]), n)()
  }
  /** The first of them is the date. */
  const onDays = (days: number[]) => {
    byWeekday = [...new Set(days)].sort()
    if (byWeekday.length < 2) byWeekday = undefined
    due = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(today, n)).find((d) => days.includes(d.getDay()))
    return every("weekly")()
  }

  // 4) So long from now.
  const MIN = "minutes?|mins?|menit|mnt"
  const HOUR = "hours?|hrs?|jam"
  const soon = (m: RegExpExecArray) => {
    const n = Number(m[1]) * (new RegExp(`^(?:${HOUR})$`, "i").test(m[2]) ? 60 : 1)
    if (n > 24 * 60) return false
    const at = addMinutes(now, n)
    time = format(at, "HH:mm")
    return on(startOfDay(at))
  }
  take(`\\b(?:in|dalam) (\\d+) (${HOUR}|${MIN})\\b`, soon) || take(`\\b(\\d+) (${HOUR}|${MIN}) lagi\\b`, soon)

  // 5) Repeats. The day in "every monday" is left for the date below.
  take(`\\b(?:${EVERY}) (?:hari )?((?:${ANY_DAY})(?:(?: ?[,&/] ?| )(?:(?:and|dan|or|atau) )?(?:${ANY_DAY}))+)\\b`, (m) =>
    onDays(m[1].toLowerCase().split(/[^\p{L}']+/u).filter((w) => w in SHORT_DAYS).map((w) => SHORT_DAYS[w])),
  ) ||
    take(`\\b(?:${EVERY}) (?:weekdays?|workdays?|work days?|hari kerja)\\b`, () => onDays([1, 2, 3, 4, 5])) ||
    take(`\\b(?:${EVERY}) (${NUMBER}) (${SPAN})\\b`, everyFew) ||
    take(`\\b(${NUMBER}) (hari|minggu|bulan|tahun) sekali\\b`, everyFew) ||
    take("\\bse(hari|minggu|bulan|tahun) sekali\\b", (m) => every(spanOf(m[1]))()) ||
    take(`\\b(?:${EVERY}) other (?=(?:${DAY})\\b)`, every("weekly", 2)) ||
    take(`\\b(?:${EVERY}) (?=(?:weekend|akhir pekan)\\b)`, every("weekly")) ||
    take(`\\b(?:${EVERY}) (?:hari )?(?=(?:${DAY})\\b)`, every("weekly")) ||
    take(`\\b(?:${EVERY}) (?=hari minggu\\b)`, every("weekly")) ||
    take(`\\b(?:${EVERY}) (?=(?:tanggal|tgl) \\d)`, every("monthly")) ||
    take(`\\b(?:${EVERY}) (day|morning|evening|night|hari|${PART})\\b`, (m) => during(m[1]) && every("daily")()) ||
    take(`\\bon the (?=\\d{1,2}(?:st|nd|rd|th) of (?:${EVERY}) month\\b)`, every("monthly")) ||
    take(`\\b(?:${EVERY}) (?:week|minggu)\\b`, every("weekly")) ||
    take(`\\b(?:${EVERY}) (?:month|bulan)\\b`, every("monthly")) ||
    take(`\\b(?:${EVERY}) (?:year|tahun)\\b`, every("yearly")) ||
    take(`\\b(?:${EVERY}) (?=\\d{1,2} (?:${MONTH})\\b)`, every("yearly"))

  // 6) The date: at most one, most specific first.
  const ON = "(?:(?:on|by|pada) )?"
  const inDays = (m: RegExpExecArray) => {
    const n = Number(m[1])
    return n <= MAX_IN_DAYS && on(/^(week|minggu)/i.test(m[2]) ? addWeeks(today, n) : addDays(today, n))
  }
  /** That day of the month, in the year that was given or the next that has it. */
  const inYear = (d: string, name: string, year?: string) => {
    const month = monthOf(name) + 1
    const day = realDay(Number(year ?? today.getFullYear()), month, Number(d))
    return on(!year && day && day < today ? addYears(day, 1) : day)
  }
  /** In this month or the next that has such a day. */
  const ofMonth = (d: string) => {
    const months = [0, 1, 2].map((n) => addMonths(startOfMonth(today), n))
    const days = months.map((first) => realDay(first.getFullYear(), first.getMonth() + 1, Number(d)))
    return on(days.find((day) => day && day >= today) ?? null)
  }
  const TH = "(?:st|nd|rd|th)?"
  const matched =
    due !== undefined ||
    takeDate(`\\b${ON}(\\d{4})-(\\d{2})-(\\d{2})\\b`, (m) => on(realDay(+m[1], +m[2], +m[3]))) ||
    // An explicit YEAR is required: "1/2 gallon", "score 3/4". With 25/12 there is only
    // one way to read it.
    takeDate(`\\b${ON}(\\d{1,2})/(\\d{1,2})/(\\d{2,4})\\b`, (m) => {
      const year = Number(m[3]) < 100 ? Number(m[3]) + 2000 : Number(m[3])
      return on(realDay(year, +m[1], +m[2]) ?? realDay(year, +m[2], +m[1]))
    }) ||
    takeDate(`\\b${ON}(\\d{1,2})${TH} (${CLEAR_MONTH})(?: (\\d{4}))?\\b`, (m) => inYear(m[1], m[2], m[3])) ||
    // The others only where they can't be anything else: "2 mar bars".
    takeDate(`\\b(?:on|by|pada) (\\d{1,2})${TH} (${MONTH})(?: (\\d{4}))?\\b`, (m) => inYear(m[1], m[2], m[3])) ||
    takeDate(`\\b(\\d{1,2})${TH} (${MONTH}) (\\d{4})\\b`, (m) => inYear(m[1], m[2], m[3])) ||
    takeDate(`\\b(\\d{1,2})${TH} (${MONTH})(?= $| \\d| (?:at|jam|pukul|${PART})\\b)`, (m) => inYear(m[1], m[2])) ||
    takeDate(`\\b${ON}(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?\\b(?![:/.]\\d)`, (m) => inYear(m[2], m[1], m[3])) ||
    takeDate(`\\b(?:pada )?(?:tanggal|tgl) (\\d{1,2})\\b`, (m) => ofMonth(m[1])) ||
    takeDate(`\\b(\\d{1,2})(?:st|nd|rd|th) of (?:${EVERY}) month\\b`, (m) => ofMonth(m[1])) ||
    // "On the 1st" alone may be a floor.
    takeDate(`\\bon the (\\d{1,2})(?:st|nd|rd|th)\\b`, (m) => repeat === "monthly" && ofMonth(m[1])) ||
    takeDate("\\b(?:in|dalam) (\\d+) (days?|weeks?|hari|minggu)\\b", inDays) ||
    takeDate("\\b(\\d+) (hari|minggu) lagi\\b", inDays) ||
    takeDate(`\\b(?:nanti (${PART})|(${PART}) ini|(tonight))\\b`, (m) => during(m[1] ?? m[2] ?? m[3]) && on(today)) ||
    takeDate("\\b(?:today|hari ini)\\b", () => on(today)) ||
    takeDate("\\b(?:besok lusa|lusa)\\b", () => on(addDays(today, 2))) ||
    takeDate("\\b(?:tomorrow|tmr|tmrw|besok)\\b", () => on(addDays(today, 1))) ||
    takeDate("\\b(?:next week|minggu depan)\\b", () => on(addDays(today, 7))) ||
    takeDate("\\b(?:(?:this )?weekend|akhir pekan(?: ini)?)\\b", () => on(upcoming(today, 6))) ||
    takeDate(`\\b${ON}hari minggu\\b(?! (?:depan|lalu))`, () => on(upcoming(today, 0))) ||
    // Not "next friday", nor "senin depan": people mean different days by it.
    takeDate(`\\b${ON}(?:hari )?(?<!next )(${DAY})\\b(?! (?:depan|lalu|kemarin))`, (m) =>
      on(upcoming(today, DAYS[m[1].toLowerCase()])),
    )

  // 7) How long it takes. "2 jam 15 menit", but "gate 3 jam 9" is a gate and a time.
  const takes = (h: string, m = "0") => {
    const n = Math.round(Number(h.replace(",", ".")) * 60) + Number(m)
    if (n < 1 || n > MAX_MINUTES) return false
    minutes = n
    return true
  }
  take(`\\b(\\d{1,2}) ?(?:${HOUR}) ?(\\d{1,2}) ?(?:${MIN})\\b`, (m) => takes(m[1], m[2])) ||
    take(`\\b(\\d{1,2}(?:[.,]\\d)?) ?(?:${HOUR})\\b(?! (?:\\d|tangan|dinding))`, (m) => takes(m[1])) ||
    take(`\\b(\\d{1,3}) ?(?:${MIN})\\b`, (m) => takes("0", m[1]))

  // 8) When.
  const at = (m: RegExpExecArray) => {
    const hour = hourOf(Number(m[1]), m[3] ?? m[4] ?? part)
    if (hour === null || Number(m[2] ?? 0) > 59) return false
    time = `${String(hour).padStart(2, "0")}:${m[2] ?? "00"}`
    return true
  }
  const plainly = (m: RegExpExecArray) => {
    const hour = m[1].length === 1 && part ? hourOf(Number(m[1]), part) : Number(m[1])
    if (hour === null || hour > 23 || Number(m[2]) > 59) return false
    time = `${String(hour).padStart(2, "0")}:${m[2]}`
    return true
  }
  if (!time) {
    take("\\b(?:at )?(\\d{1,2})(?:[:.](\\d{2}))? ?(am|pm)\\b", at) ||
      // "Makan malam jam 7" is at 19:00, and stays "Makan malam".
      take(`\\b(?:jam|pukul) (\\d{1,2})(?:[:.](\\d{2}))?(?: (${PART}))?(?<=\\b(?:(${PART}) )?(?:jam|pukul) [\\d:.]+(?: \\w+)?)\\b(?! malam| ?-)`, at) ||
      take("\\bat (\\d{1,2}):(\\d{2})\\b", plainly) ||
      take("(?<![\\d.:])\\b([01]\\d|2[0-3]):([0-5]\\d)\\b(?! ?-)", plainly)
  }

  // 9) How long, in short: "45m", "1j30m". Only at either end, for "10m cable" is a cable,
  //    and 100 m are run.
  const SHORT = "(?:(\\d{1,2})[hj] ?(\\d{1,2})m|(\\d{1,2}(?:[.,]\\d)?)[hj]|(\\d{1,3})m)"
  const short = (m: RegExpExecArray) =>
    Number(m[4] ?? 1) % 100 !== 0 && (m[4] ? takes("0", m[4]) : takes(m[1] ?? m[3], m[2]))
  if (minutes === undefined) take(`(?<= )${SHORT} $`, short) || take(`^ ${SHORT}(?= )`, short)

  const title = text.trim()

  // A time without a day is the next one, unless the AI is to say which day it is.
  if (!matched && time && !hasDateHint(title)) {
    const next = new Date(`${ymd(today)}T${time}`)
    due = next > now ? today : addDays(today, 1)
  }
  if (repeat && !due) due = today

  return {
    title,
    tags,
    priority,
    dueDate: due && ymd(due),
    matchedDate: due !== undefined,
    time,
    minutes,
    repeat,
    interval,
    byWeekday,
    list,
  }
}

// Temporal phrases the deterministic parser does NOT resolve, ANCHORED so ordinary
// words don't false-trigger ("Email May about the budget", "Plan next sprint",
// "score 3/4" must all be false). Only consulted when parseQuickAdd found no date,
// to decide whether asking the AI is worthwhile.
const MONTHS =
  "jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|jun(e)?|jul(y)?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?"
const WEEKDAY_FULL = "monday|tuesday|wednesday|thursday|friday|saturday|sunday"

const DATE_HINT_PATTERNS: RegExp[] = [
  new RegExp(`\\b(?:${MONTHS})\\s+\\d{1,2}\\b`, "i"), // "aug 1"
  new RegExp(`\\b\\d{1,2}\\s+(?:${MONTHS})\\b`, "i"), // "1 aug"
  /\b\d{1,2}(st|nd|rd|th)\b/i, // "the 15th"
  new RegExp(`\\b(?:this|next|last)\\s+(?:week|month|year|quarter|weekend|${WEEKDAY_FULL})\\b`, "i"),
  /\b(?:end|start|beginning)\s+of\s+(?:the\s+)?(?:week|month|quarter|year)\b/i,
  /\b(?:tomorrow|today|tonight|tmr|tmrw|payday)\b/i,
  /\bin\s+\d+\s+(?:days?|weeks?|months?|years?)\b/i,
  new RegExp(`\\b(?:${DAY}|bulan|tahun)\\s+depan\\b`, "i"),
  /\b(?:awal|pertengahan|akhir)\s+(?:minggu|bulan|tahun)\b/i,
  /\b(?:gajian|\d+\s+(?:bulan|tahun)\s+lagi)\b/i,
]

export function hasDateHint(text: string): boolean {
  return DATE_HINT_PATTERNS.some((re) => re.test(text))
}
