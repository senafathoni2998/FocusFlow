import { startOfDay } from "date-fns"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { ApiError, notFound } from "@/lib/apiResponse"
import { cappedEndTime, minutesOf } from "@/lib/sessionTiming"
import type { UserClock } from "@/lib/userClock"

/**
 * Focus (pomodoro) sessions, for the web timer (`src/app/actions/sessions.ts`) and
 * the mobile API alike. Feeds each task's derived `actualMin`.
 */

const startSchema = z.object({
  taskId: z.string().nullable().optional(),
  type: z.enum(["pomodoro", "short-break", "long-break"]).default("pomodoro"),
  duration: z.number().int().positive().max(24 * 60 * 60),
  /**
   * When the session actually began, for a client replaying one it recorded
   * offline. Omit it and the server stamps now, exactly as before.
   *
   * The server used to stamp unconditionally, which made focus sessions
   * unqueueable: a flight's pomodoros all landed at the instant the wifi
   * reconnected, putting hours of focus time on the wrong DAY in every
   * analytics chart, because actualMin and "Focus (7d)" are both derived from
   * these rows.
   */
  startTime: z.string().datetime().optional(),
})

/** How far back a client may claim a session started. */
const MAX_BACKDATE_MS = 30 * 24 * 60 * 60 * 1000

export async function startSession(userId: string, input: unknown) {
  const v = startSchema.parse(input)
  // If a task was named, ensure the caller owns it (avoid attaching to a foreign task).
  if (v.taskId) {
    const task = await prisma.task.findFirst({ where: { id: v.taskId, userId }, select: { id: true } })
    if (!task) throw notFound("Task not found")
  }
  await closeAbandoned(userId)

  return prisma.focusSession.create({
    data: {
      type: v.type,
      duration: v.duration,
      status: "running",
      startTime: clampedStart(v.startTime),
      userId,
      taskId: v.taskId ?? null,
    },
  })
}

/**
 * Accept a client's start instant, bounded at both ends.
 *
 * Clamped FORWARD to now, because a session cannot have started in the future
 * and a device with a fast clock would otherwise book focus time into tomorrow.
 * Clamped BACKWARD to 30 days, which is comfortably past the client queue's own
 * 14-day expiry — anything older is not a replayed session, and letting it
 * through would rewrite historical stats for any day the caller chose.
 */
function clampedStart(raw: string | undefined): Date {
  const now = new Date()
  if (!raw) return now
  const t = new Date(raw)
  if (isNaN(t.getTime())) return now
  if (t.getTime() > now.getTime()) return now
  if (now.getTime() - t.getTime() > MAX_BACKDATE_MS) {
    return new Date(now.getTime() - MAX_BACKDATE_MS)
  }
  return t
}

/**
 * How long a running session is left alone: as long as somebody may still report
 * its end. A paused timer, a laptop closed on one and a phone that finished one
 * without signal all report late, the last of them by up to the 14 days its queue
 * keeps trying. A session closed here can no longer be completed, so doing it as
 * soon as the planned end had passed threw away focus time that was real.
 */
const ABANDONED_AFTER_MS = 14 * 24 * 60 * 60 * 1000

/**
 * Close this user's sessions that nobody will report any more, or they stay
 * "running" for good. When they ended is not known, so no endTime is made up.
 */
async function closeAbandoned(userId: string) {
  await prisma.focusSession.updateMany({
    where: {
      userId,
      status: "running",
      startTime: { lt: new Date(Date.now() - ABANDONED_AFTER_MS) },
    },
    data: { status: "cancelled" },
  })
}

export async function completeSession(userId: string, id: string) {
  const existing = await prisma.focusSession.findFirst({ where: { id, userId } })
  if (!existing) throw notFound("Session not found")
  // Asked before, and the answer got lost: it is done, so say so. Completing it
  // again would re-derive its endTime.
  if (existing.status === "completed") return existing
  // Only a RUNNING session can be completed. Without this, completing an already
  // cancelled session flipped it to "completed" and stamped an endTime — and
  // focus metrics filter on status "completed", so a session the user explicitly
  // abandoned started counting as focus time.
  if (existing.status !== "running") {
    throw new ApiError(409, "Session is not running")
  }
  return prisma.focusSession.update({
    where: { id },
    // Capped at the planned duration — see cappedEndTime. A phone that sleeps mid
    // timer would otherwise persist a multi-hour "pomodoro" into every focus metric.
    data: {
      status: "completed",
      endTime: cappedEndTime(existing.startTime, existing.duration),
    },
  })
}

export async function cancelSession(userId: string, id: string) {
  const existing = await prisma.focusSession.findFirst({ where: { id, userId } })
  if (!existing) throw notFound("Session not found")
  // Symmetrical with completeSession: cancelling a finished session would
  // otherwise rewrite a completed row's status and endTime.
  if (existing.status === "cancelled") return { success: true }
  if (existing.status !== "running") {
    throw new ApiError(409, "Session is not running")
  }
  await prisma.focusSession.update({
    where: { id },
    // Same clamp as completeSession. A device that sleeps mid-timer and cancels
    // on wake would otherwise persist a multi-hour span for a 25-minute session.
    // Cancelled rows are excluded from focus metrics today, so nothing is
    // currently wrong downstream — but storing a duration that never happened
    // is a trap for the first query that stops filtering on status.
    data: { status: "cancelled", endTime: cappedEndTime(existing.startTime, existing.duration) },
  })
  return { success: true }
}

/** Upper bound on the history window, so no caller can ask for an unbounded scan. */
export const MAX_SESSION_DAYS = 366

export async function getUserSessions(userId: string, days = 30) {
  // Clamped here as well as at the route, so the service is safe for any future
  // caller rather than trusting each one to validate.
  days = Number.isInteger(days) ? Math.min(Math.max(days, 1), MAX_SESSION_DAYS) : 30
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)
  return prisma.focusSession.findMany({
    where: { userId, startTime: { gte: startDate } },
    include: { task: { select: { title: true } } },
    orderBy: { startTime: "desc" },
  })
}

/** Minutes of focus since midnight where the user is: pomodoros that ran to the end. */
export async function focusToday(userId: string, clock: UserClock): Promise<number> {
  const sessions = await prisma.focusSession.findMany({
    where: {
      userId,
      status: "completed",
      type: "pomodoro",
      startTime: { gte: clock.momentOf(startOfDay(clock.now)) },
    },
    select: { startTime: true, endTime: true },
  })
  return sessions.reduce((sum, s) => sum + minutesOf(s), 0)
}
