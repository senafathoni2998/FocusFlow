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
    fill((language === "id" && INDONESIAN[text]) || text, values)
  return Object.assign(t, language === "id" ? INDONESIAN_WAYS : ENGLISH, {
    language,
    /** One of two texts, by number: `t.count(n, "1 task", "{n} tasks")`. In Indonesian there is only the second. */
    count: (n: number, one: string, many: string, values?: Values) =>
      t(n === 1 && language === "en" ? one : many, { n, ...values }),
  })
}
export type Translator = ReturnType<typeof translator>
