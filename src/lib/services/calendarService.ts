import { randomBytes } from "crypto"
import { prisma } from "@/lib/prisma"
import { buildCalendar } from "@/lib/ics"
import { TERMINAL_STATUSES } from "@/lib/taskConstants"

/**
 * The calendar link. A calendar app cannot sign in, so the address is the key: whoever
 * has it can read the titles, until there is a new one or none.
 */

const linkOf = (origin: string, token: string) => `${origin}/api/calendar/${token}.ics`

export async function getCalendarLink(userId: string, origin: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { calendarToken: true } })
  return user?.calendarToken ? linkOf(origin, user.calendarToken) : null
}

/** A link that replaces the one there was. */
export async function newCalendarLink(userId: string, origin: string) {
  const calendarToken = randomBytes(32).toString("base64url")
  await prisma.user.update({ where: { id: userId }, data: { calendarToken } })
  return linkOf(origin, calendarToken)
}

export async function stopCalendarLink(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { calendarToken: null } })
}

/** The open tasks with a date, as a calendar. Null for a token that nobody has. */
export async function calendarOf(token: string, origin: string) {
  if (!/^[\w-]{43}$/.test(token)) return null
  const user = await prisma.user.findUnique({ where: { calendarToken: token }, select: { id: true } })
  if (!user) return null
  const tasks = await prisma.task.findMany({
    // Steps are part of their task, and have no place of their own in a calendar.
    where: { userId: user.id, parentTaskId: null, dueDate: { not: null }, status: { notIn: TERMINAL_STATUSES } },
    select: { id: true, title: true, dueDate: true, updatedAt: true, recurrence: true },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
  })
  return buildCalendar(tasks, origin)
}
