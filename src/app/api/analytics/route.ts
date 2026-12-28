import { NextResponse } from "next/server"
import { eachDayOfInterval } from "date-fns"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { localDayKey } from "@/lib/habitStats"
import { userClock } from "@/lib/userClock"

export async function GET(request: Request) {
  const session = await auth()

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const url = new URL(request.url)
    const days = Math.min(Math.max(parseInt(url.searchParams.get("days") ?? "") || 30, 1), 366)

    const startDate = new Date()
    startDate.setDate(startDate.getDate() - days)

    // Fetch sessions with task info
    const sessions = await prisma.focusSession.findMany({
      where: {
        userId: session.user.id,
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
      where: { userId: session.user.id, parentTaskId: null }
    })

    // Start times of completed pomodoros over ~2 years, for the focus streak (the
    // streak needs a long history and is bucketed by LOCAL day on the client).
    const streakStart = new Date()
    streakStart.setDate(streakStart.getDate() - 366 * 2)
    const streakSessions = await prisma.focusSession.findMany({
      where: {
        userId: session.user.id,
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
    const minutesOf = (s: (typeof sessions)[number]) =>
      s.endTime ? Math.floor((new Date(s.endTime).getTime() - s.startTime.getTime()) / 60000) : 0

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

    return NextResponse.json({
      dailyData,
      taskStats,
      sessionStats,
      peakHours,
      focusSessionStarts
    })
  } catch (error) {
    console.error("Analytics error:", error)
    return NextResponse.json(
      { error: "Failed to fetch analytics" },
      { status: 500 }
    )
  }
}
