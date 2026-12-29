import { differenceInCalendarDays, startOfDay, subDays } from "date-fns"
import { prisma } from "@/lib/prisma"
import { dayForBrowser, type UserClock } from "@/lib/userClock"
import { translator, type Translator } from "@/lib/i18n"
import { chosenLanguage } from "@/lib/i18n/server"

/** From when on a task is asked about: it is not going to be done like this. */
const OFTEN = 3
const LATE_DAYS = 7
const OLD_DAYS = 30

/** "9 days", "3 weeks", "2 months" */
function ago(days: number, t: Translator): string {
  if (days < 14) return t("{n} days", { n: days })
  if (days < 60) return t("{n} weeks", { n: Math.floor(days / 7) })
  return t("{n} months", { n: Math.floor(days / 30) })
}

/**
 * Tasks that need a decision and not another day: put off again and again, late for a
 * week, or without a day for a month. Those that have waited the longest first.
 */
export async function undecided(userId: string, clock: UserClock) {
  const today = startOfDay(clock.now)
  const old = clock.momentOf(subDays(today, OLD_DAYS))
  const tasks = await prisma.task.findMany({
    where: {
      userId,
      parentTaskId: null,
      recurrenceId: null, // its next day comes by itself
      status: { in: ["todo", "in-progress"] },
      AND: [
        { OR: [{ startDate: null }, { startDate: { lte: today } }] },
        {
          OR: [
            // Late once more. With a day to come, the decision has been made.
            { postponed: { gte: OFTEN }, dueDate: { lt: today } },
            { dueDate: { lte: subDays(today, LATE_DAYS) } },
            { dueDate: null, createdAt: { lt: old }, updatedAt: { lt: old } },
          ],
        },
      ],
    },
    select: { id: true, title: true, status: true, priority: true, dueDate: true, createdAt: true, postponed: true },
  })

  const t = translator(await chosenLanguage())
  return tasks
    .map(({ createdAt, dueDate, postponed, ...task }) => {
      const late = dueDate ? Math.max(0, differenceInCalendarDays(today, dueDate)) : 0
      const age = differenceInCalendarDays(today, clock.at(createdAt))
      const why = [
        postponed >= OFTEN && t("Put off {n} times", { n: postponed }),
        late >= LATE_DAYS && t(postponed >= OFTEN ? "late for {time}" : "Late for {time}", { time: ago(late, t) }),
        !dueDate && postponed < OFTEN && t("Here for {time} without a day", { time: ago(age, t) }),
      ]
      return {
        ...task,
        dueDate: dayForBrowser(dueDate),
        why: why.filter(Boolean).join(", "),
        weight: postponed * LATE_DAYS + late + (dueDate ? 0 : age / 4),
      }
    })
    .sort((a, b) => b.weight - a.weight)
    .map(({ weight: _, ...task }) => task)
}

export type Undecided = Awaited<ReturnType<typeof undecided>>[number]
