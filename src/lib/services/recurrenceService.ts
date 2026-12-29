import type { RecurrenceRule } from "@prisma/client"
import { z } from "zod"
import { parseDateInput } from "@/lib/dateInput"
import { prisma } from "@/lib/prisma"
import { MOST_TIMES, RECURRENCE_FREQS, simply, type RecurrenceFreq, type Repeat } from "@/lib/recurrence"

const freq = z.enum(RECURRENCE_FREQS as [RecurrenceFreq, ...RecurrenceFreq[]])

/** How a task repeats, as a client says it: all of it (Repeat), or no more than how often. */
export const recurrenceSchema = z
  .union([
    freq,
    z
      .object({
        freq,
        interval: z.number().int().min(1).max(99).default(1),
        byWeekday: z.array(z.number().int().min(0).max(6)).max(50).default([]),
        anchorMode: z.enum(["due", "completion"]).default("due"),
        until: z.string().refine((day) => parseDateInput(day)).nullable().default(null),
        times: z.number().int().min(1).max(MOST_TIMES).nullable().default(null),
      })
      .transform((r) => ({ ...r, byWeekday: r.freq === "weekly" ? [...new Set(r.byWeekday)].sort() : [] })),
  ])
  .nullable()
  .optional()

export type RecurrenceInput = z.infer<typeof recurrenceSchema>

interface Repeating {
  recurrence: RecurrenceRule | null
  dueDate: Date | null
  startDate: Date | null
}

/** A task that is about to be made. */
export const NEW_TASK: Repeating = { recurrence: null, dueDate: null, startDate: null }

/** Until, and how many occurrences there are in all. */
const endOf = ({ until, times }: Repeat, done: number) => ({
  until: parseDateInput(until),
  count: times && done + times,
})
const scheduleOf = ({ freq, interval, byWeekday, anchorMode }: Repeat | RecurrenceRule) => ({
  freq, interval, byWeekday, anchorMode,
})

/**
 * Make the rule of a task what `input` says, for a task that is on `date` from now on.
 * `was` is the task as it is in the database.
 *
 * Returns what its `recurrenceId` has to become: undefined when it can stay, and null
 * when the task does not repeat any more. The rule can be deleted after that.
 */
export async function writeRule(
  userId: string,
  was: Repeating,
  input: RecurrenceInput,
  date: Date | null,
): Promise<string | null | undefined> {
  const rule = was.recurrence
  if (input === null) return rule ? null : undefined

  if (!rule) {
    if (!input) return undefined
    const wanted = typeof input === "string" ? simply(input) : input
    const made = await prisma.recurrenceRule.create({
      data: { ...scheduleOf(wanted), ...endOf(wanted, 0), anchorDate: date, completedCount: 0, userId },
    })
    return made.id
  }

  const anchorAt = (was.dueDate ?? was.startDate)?.getTime()
  const moved = date?.getTime() !== anchorAt
  const left = rule.count && Math.max(1, rule.count - rule.completedCount)

  // The phone says how often and no more, also when it saves something else. That is
  // nothing new then, and what else there is to the rule stays.
  if (input === undefined || input === rule.freq) {
    if (moved) {
      await prisma.recurrenceRule.update({
        where: { id: rule.id },
        data: { ...scheduleOf(rule), until: rule.until, count: left, anchorDate: date, completedCount: 0 },
      })
    }
    return undefined
  }

  const wanted = typeof input === "string" ? simply(input) : input
  if (moved || JSON.stringify(scheduleOf(wanted)) !== JSON.stringify(scheduleOf(rule))) {
    // From here on, and counted from here: the next one is so many after the anchor.
    await prisma.recurrenceRule.update({
      where: { id: rule.id },
      data: { ...scheduleOf(wanted), ...endOf(wanted, 0), anchorDate: date, completedCount: 0 },
    })
    return undefined
  }
  const end = endOf(wanted, rule.completedCount)
  if (end.count !== rule.count || end.until?.getTime() !== rule.until?.getTime()) {
    await prisma.recurrenceRule.update({ where: { id: rule.id }, data: end })
  }
  return undefined
}
