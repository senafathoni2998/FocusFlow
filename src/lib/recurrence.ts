import { addDays, addWeeks, addMonths, addYears, isAfter } from "date-fns"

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

/**
 * The next occurrence strictly after `from`, or null when exhausted (the count
 * limit is reached, or the next date would be past `until`).
 *
 * All but the daily ones on a fixed schedule (anchorMode !== "completion") are
 * computed from the ORIGINAL anchor as `anchor + interval*N`, where N is the
 * occurrence number being produced. That way a short month (Feb for a "31st" task)
 * clamps for that month but the next long month recovers to the 31st — instead of
 * the clamp compounding when the already-clamped `from` is fed back in.
 *
 * It also keeps a series where it was when one of its tasks was done on another day:
 * a Monday that was put off to Wednesday (moveTasks) is followed by a Monday.
 */
export function computeNextOccurrence(rule: RecurrenceLike, from: Date): Occurrence | null {
  // count = total occurrences; this completion makes it completedCount + 1.
  if (rule.count != null && (rule.completedCount ?? 0) + 1 >= rule.count) return null

  const interval = rule.interval && rule.interval > 0 ? rule.interval : 1
  const useAnchor = rule.anchorMode !== "completion" && rule.anchorDate != null
  let number = (rule.completedCount ?? 0) + 1

  const inSeries = (add: (date: Date, amount: number) => Date) => {
    if (!useAnchor) return add(from, interval)
    const anchor = new Date(rule.anchorDate!)
    while (add(anchor, interval * number) <= from) number++ // put off past the next one
    return add(anchor, interval * number)
  }

  let next: Date
  switch (rule.freq) {
    case "daily":
      next = addDays(from, interval)
      break
    case "weekly":
      next =
        rule.byWeekday && rule.byWeekday.length > 0
          ? nextWeekday(from, rule.byWeekday)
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

/** The dates after `from` on which it will be due, up to `until`. */
export function laterOccurrences(rule: RecurrenceLike, from: Date, until: Date): Date[] {
  const dates: Date[] = []
  let at: Occurrence | null = { date: from, number: rule.completedCount ?? 0 }
  while ((at = computeNextOccurrence({ ...rule, completedCount: at.number }, at.date)) && at.date <= until) {
    dates.push(at.date)
  }
  return dates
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
 * due" stays 20 minutes before due on the next occurrence.
 *
 * @param previousRef the date the reminders were set relative to (the old dueDate,
 *                    falling back to startDate); null when the task had neither, in
 *                    which case there is no meaningful shift and reminders are left
 *                    alone.
 */
export function shiftedReminders(
  reminders: { id: string; triggerAt: Date | string }[] | null | undefined,
  previousRef: Date | null | undefined,
  next: Date,
): { id: string; triggerAt: Date }[] {
  if (!previousRef || !reminders?.length) return []
  const shiftMs = next.getTime() - new Date(previousRef).getTime()
  if (shiftMs === 0) return []
  return reminders.map((r) => ({
    id: r.id,
    triggerAt: new Date(new Date(r.triggerAt).getTime() + shiftMs),
  }))
}

/** The next calendar day strictly after `from` whose weekday is in the set. */
function nextWeekday(from: Date, weekdays: number[]): Date {
  const days = Array.from(new Set(weekdays))
  for (let i = 1; i <= 7; i++) {
    const cand = addDays(from, i)
    if (days.includes(cand.getDay())) return cand
  }
  return addWeeks(from, 1)
}
