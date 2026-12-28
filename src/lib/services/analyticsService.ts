import { prisma } from "@/lib/prisma"
import { userClock } from "@/lib/userClock"

/**
 * Lightweight dashboard summary for the mobile API. Composed server-side so the
 * home screen renders in one round-trip: task status counts, overdue/due-today,
 * completions, and focus minutes over a trailing window. The day boundaries are
 * the user's, written the way task dueDates are stored (server-local midnight).
 */

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export async function getDashboard(userId: string) {
  const clock = await userClock()
  const todayStart = startOfLocalDay(clock.now)
  const tomorrowStart = new Date(todayStart)
  tomorrowStart.setDate(tomorrowStart.getDate() + 1)
  const weekAgo = new Date(todayStart)
  weekAgo.setDate(weekAgo.getDate() - 7)

  // Only top-level tasks count toward the headline board numbers (subtasks roll up).
  const tasks = await prisma.task.findMany({
    where: { userId, parentTaskId: null },
    select: { status: true, dueDate: true, completedAt: true },
  })

  const byStatus = { todo: 0, "in-progress": 0, completed: 0, "wont-do": 0 } as Record<string, number>
  let overdue = 0
  let dueToday = 0
  let completedToday = 0
  let completedThisWeek = 0

  for (const t of tasks) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1
    const open = t.status === "todo" || t.status === "in-progress"
    if (t.dueDate) {
      const due = new Date(t.dueDate)
      if (open && due < todayStart) overdue++
      if (open && due >= todayStart && due < tomorrowStart) dueToday++
    }
    // `completedAt` alone is not "completed": TERMINAL_STATUSES includes
    // "wont-do", and both task write paths stamp completedAt for ANY terminal
    // status. Counting it unfiltered meant abandoning a task showed up on the
    // dashboard as having finished one — the metric rewarded giving up.
    if (t.completedAt && t.status === "completed") {
      const c = clock.at(t.completedAt)
      if (c >= todayStart && c < tomorrowStart) completedToday++
      // Upper-bounded like completedToday. No write path can produce a future
      // completedAt today (every one is server-stamped), but an unbounded
      // comparison would count one the moment an import or backfill could.
      if (c >= weekAgo && c < tomorrowStart) completedThisWeek++
    }
  }

  const sessions = await prisma.focusSession.findMany({
    where: { userId, status: "completed", type: "pomodoro", startTime: { gte: clock.momentOf(weekAgo) } },
    select: { startTime: true, endTime: true },
  })
  let focusMinutesThisWeek = 0
  for (const s of sessions) {
    if (!s.endTime) continue
    const m = Math.floor((new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 60000)
    if (m > 0) focusMinutesThisWeek += m
  }

  const [activeGoals, habitCount] = await Promise.all([
    prisma.goal.count({ where: { userId, status: "active" } }),
    prisma.habit.count({ where: { userId, archived: false } }),
  ])

  return {
    tasks: {
      total: tasks.length,
      byStatus,
      overdue,
      dueToday,
      completedToday,
      completedThisWeek,
    },
    focusMinutesThisWeek,
    activeGoals,
    habitCount,
  }
}
