import { format } from "date-fns"
import { id as indonesian } from "date-fns/locale/id"
import { formatMinutes } from "@/lib/duration"
import { isRecurrenceFreq, recurrenceLabel, unitOf, WEEKDAYS, type RecurrenceFreq } from "@/lib/recurrence"
import type { RecurrenceSummary } from "@/types/task"
import { INDONESIAN } from "./indonesian"

export type Language = "en" | "id"

type Values = Record<string, string | number>

const midnight = (day: string) => new Date(`${day}T00:00`)
const fill = (text: string, values?: Values) =>
  values ? text.replace(/\{(\w+)\}/g, (all, name: string) => String(values[name] ?? all)) : text

/**
 * A word that English has one of and Indonesian two, is told apart by what follows a bar:
 * `t("Later|week")`. In English that is left off again.
 */
const CONTEXT = /\|[a-z]+$/

/** What the server says with a number or a day in it, which is no key as it stands. */
const SHAPES = [
  "A tag can have at most {n} characters.",
  "A task can have at most {n} tags.",
  "A task can have at most {n} reminders.",
  "This was finished already. It is on {day} now.",
  "Export failed ({status})",
  "{provider} no longer offers the model {model}. Pick another provider in Settings, or set {name} on the server.",
  "{provider} takes no more questions for now. Try again in a little while.",
  "{provider} takes no more questions for the next {n} minutes.",
  "This is too long for {provider}. Make it shorter, or pick another provider in Settings.",
  "{provider} does not accept the key on the server.",
  "{provider} does not answer. Try again in a little while.",
].map((shape) => ({
  shape,
  names: [...shape.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
  like: new RegExp(`^${shape.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, "(.+?)")}$`),
}))

const HARI_OF: Record<string, string> = { Sun: "Min", Mon: "Sen", Tue: "Sel", Wed: "Rab", Thu: "Kam", Fri: "Jum", Sat: "Sab" }
const BULAN_OF: Record<string, string> = { May: "Mei", Aug: "Agu", Oct: "Okt", Dec: "Des" }
/** "Mon, Dec 28" -> "Sen, 28 Des" */
const dayInIndonesian = (day: string) =>
  day.replace(/^(\w{3}), (\w{3}) (\d+)$/, (_, week: string, month: string, date: string) =>
    `${HARI_OF[week] ?? week}, ${date} ${BULAN_OF[month] ?? month}`)

/** Days and lengths of time, which take more than a list of words. */
const ENGLISH = {
  /** "Mon, Dec 28" */
  day: (day: string) => format(midnight(day), "EEE, MMM d"),
  /** "Monday, December 28" */
  longDay: (day: string) => format(midnight(day), "EEEE, MMMM d"),
  /** "Dec 28" */
  date: (day: string) => format(midnight(day), "MMM d"),
  /** "December 2026" */
  month: (date: Date) => format(date, "MMMM yyyy"),
  /** "1h 15m" */
  minutes: formatMinutes,
  /** "Every 2 weeks: Mon" */
  repeat: recurrenceLabel,
  /** "weeks", after a number */
  unit: unitOf,
  /** 0-6, Sunday first. */
  weekday: (day: number) => WEEKDAYS[day],
}

const UNITS: Record<RecurrenceFreq, string> = { daily: "hari", weekly: "minggu", monthly: "bulan", yearly: "tahun" }
const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"]
const inIndonesian = (pattern: string) => (day: string) => format(midnight(day), pattern, { locale: indonesian })

const INDONESIAN_WAYS: typeof ENGLISH = {
  day: inIndonesian("EEE, d MMM"),
  longDay: inIndonesian("EEEE, d MMMM"),
  date: inIndonesian("d MMM"),
  month: (date) => format(date, "MMMM yyyy", { locale: indonesian }),
  minutes: (minutes) => formatMinutes(minutes).replace("h", " j").replace("m", " m"),
  repeat({ freq, interval = 1, byWeekday = [] }: RecurrenceSummary) {
    if (!isRecurrenceFreq(freq)) return "Berulang"
    const every = `Tiap ${interval > 1 ? `${interval} ` : ""}${UNITS[freq]}`
    if (freq !== "weekly" || byWeekday.length === 0) return every
    const days = [...byWeekday].sort()
    const named = days.join() === "1,2,3,4,5" ? "hari kerja" : days.map((d) => HARI[d].slice(0, 3)).join(", ")
    return interval > 1 ? `${every}: ${named}` : `Tiap ${named}`
  },
  unit: (freq) => UNITS[freq],
  weekday: (day) => HARI[day],
}

/**
 * Says what is on the screen in the language of the user. The English text is its own key:
 * `t("Settings")`, `t("Moved “{title}” to {day}", { title, day })`. So the code can be read,
 * and what has no translation yet is still something to read.
 */
export function translator(language: Language) {
  const t = (text: string, values?: Values) =>
    fill((language === "id" && INDONESIAN[text]) || text.replace(CONTEXT, ""), values)
  /**
   * What came from elsewhere, in English: an error of the server, the text of a note. It is
   * put into Indonesian here, where it is shown. What is not known stays as it is.
   */
  const said = (text: string): string => {
    if (language === "en") return text
    if (Object.prototype.hasOwnProperty.call(INDONESIAN, text)) return INDONESIAN[text]
    for (const { shape, names, like } of SHAPES) {
      const found = like.exec(text)
      if (!found) continue
      return t(shape, Object.fromEntries(names.map((name, i) => [name, name === "day" ? dayInIndonesian(found[i + 1]) : found[i + 1]])))
    }
    return text
  }
  const ways = language === "id" ? INDONESIAN_WAYS : ENGLISH
  return Object.assign(t, ways, {
    language,
    said,
    /** "Mon, Dec 28", and with the year if that is another than this one. Only after mount: the server's clock is another. */
    dayAndYear: (day: string) => {
      const year = midnight(day).getFullYear()
      return ways.day(day) + (year === new Date().getFullYear() ? "" : ` ${year}`)
    },
    /** For `toLocale…`: undefined is what the device says. */
    locale: language === "id" ? "id-ID" : undefined,
    /** "8", "0.25" / "0,25" and "2,500,000" / "2.500.000": no more than two decimals, unless more are asked for. */
    number: (n: number, decimals = 2) => n.toLocaleString(language === "id" ? "id-ID" : "en-US", { maximumFractionDigits: decimals }),
    /** One of two texts, by number: `t.count(n, "1 task", "{n} tasks")`. In Indonesian there is only the second. */
    count: (n: number, one: string, many: string, values?: Values) =>
      t(n === 1 && language === "en" ? one : many, { n, ...values }),
  })
}
export type Translator = ReturnType<typeof translator>
