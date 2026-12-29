import { eachDayOfInterval } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import { prisma } from "@/lib/prisma"
import { minutesOf } from "@/lib/sessionTiming"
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
  // Seven days with today, as the phone calls it.
  const weekStart = new Date(todayStart)
  weekStart.setDate(weekStart.getDate() - 6)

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
      if (c >= weekStart && c < tomorrowStart) completedThisWeek++
    }
  }

  const sessions = await prisma.focusSession.findMany({
    where: { userId, status: "completed", type: "pomodoro", startTime: { gte: clock.momentOf(weekStart) } },
    select: { startTime: true, endTime: true },
  })
  const focusSince = (start: Date) =>
    sessions.filter((s) => clock.at(s.startTime) >= start).reduce((sum, s) => sum + minutesOf(s), 0)

  const [activeGoals, habitCount, user] = await Promise.all([
    prisma.goal.count({ where: { userId, status: "active" } }),
    prisma.habit.count({ where: { userId, archived: false } }),
    prisma.user.findUnique({ where: { id: userId }, select: { focusGoalMin: true } }),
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
    focusMinutesThisWeek: focusSince(weekStart),
    focusMinutesToday: focusSince(todayStart),
    focusGoalMin: user?.focusGoalMin ?? null,
    activeGoals,
    habitCount,
  }
}

/** What the web's dashboard shows: focus over the last `days` days, and how the tasks stand. */
export async function getAnalytics(userId: string, days: number) {
  const startDate = new Date()
  startDate.setDate(startDate.getDate() - days)

  // Fetch sessions with task info
  const sessions = await prisma.focusSession.findMany({
    where: {
      userId,
      startTime: { gte: startDate }
    },
    include: {
      task: {
        select: { title: true, status: true, priority: true }
      }
    },
    orderBy: { startTime: "desc" }
  })

  // Fetch tasks — top-level only. Subtasks are counted within their parent's
  // progress, not as standalone tasks (matches the board/list/sidebar).
  const tasks = await prisma.task.findMany({
    where: { userId, parentTaskId: null }
  })

  // Start times of completed pomodoros over ~2 years, for the focus streak (the
  // streak needs a long history and is bucketed by LOCAL day on the client).
  const streakStart = new Date()
  streakStart.setDate(streakStart.getDate() - 366 * 2)
  const streakSessions = await prisma.focusSession.findMany({
    where: {
      userId,
      status: "completed",
      type: "pomodoro",
      startTime: { gte: streakStart }
    },
    select: { startTime: true },
    orderBy: { startTime: "desc" }
  })
  const focusSessionStarts = streakSessions.map((s) => s.startTime.toISOString())

  // Focus time is pomodoros that ran to the end. Breaks are rest, and a cancelled
  // session is one the user took back: both used to be added up here as focus.
  const focusSessions = sessions.filter((s) => s.type === "pomodoro")
  const finished = focusSessions.filter((s) => s.status === "completed")

  const clock = await userClock()

  // Calculate daily focus time. Every day is in it, also one without: left out,
  // a week off looked like any other step from one day to the next.
  const window = { start: clock.at(startDate), end: clock.now }
  const dailyFocusTime: Record<string, number> = Object.fromEntries(
    eachDayOfInterval(window).map((day) => [localDayKey(day), 0]),
  )
  const sessionsPerDay: Record<string, number> = {}

  finished.forEach((session) => {
    const dateKey = localDayKey(clock.at(session.startTime))

    dailyFocusTime[dateKey] = (dailyFocusTime[dateKey] || 0) + minutesOf(session)
    sessionsPerDay[dateKey] = (sessionsPerDay[dateKey] || 0) + 1
  })

  // Convert to arrays
  const dailyData = Object.entries(dailyFocusTime).map(([date, minutes]) => ({
    date,
    minutes,
    sessions: sessionsPerDay[date] || 0
  }))

  // Task distribution
  const taskStats = {
    total: tasks.length,
    todo: tasks.filter((t) => t.status === "todo").length,
    inProgress: tasks.filter((t) => t.status === "in-progress").length,
    completed: tasks.filter((t) => t.status === "completed").length,
    highPriority: tasks.filter((t) => t.priority === "high").length,
    mediumPriority: tasks.filter((t) => t.priority === "medium").length,
    lowPriority: tasks.filter((t) => t.priority === "low").length
  }

  // Session stats
  const sessionStats = {
    total: focusSessions.length,
    completed: finished.length,
    cancelled: focusSessions.filter((s) => s.status === "cancelled").length,
    totalMinutes: finished.reduce((acc, s) => acc + minutesOf(s), 0)
  }

  // Peak productivity hours
  const hourlyData: Record<number, number> = {}
  finished.forEach((session) => {
    const hour = clock.at(session.startTime).getHours()
    hourlyData[hour] = (hourlyData[hour] || 0) + 1
  })

  const peakHours = Object.entries(hourlyData)
    .map(([hour, count]) => ({ hour: parseInt(hour), count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)

  return { dailyData, taskStats, sessionStats, peakHours, focusSessionStarts }
}
