import { format } from 'date-fns'
import { isDemo } from '@/lib/demo'
import { computeGoalProgress } from '@/lib/goalStats'
import { habitStatsAt } from '@/lib/habitStats'
import { AITrouble, ask, getAIClient } from '@/lib/aiProviders'
import { translator, type Translator } from '@/lib/i18n'
import { chosenLanguage } from '@/lib/i18n/server'
import { userClock, type UserClock } from '@/lib/userClock'
import type { Habit } from '@/types/habit'

// The AI client is resolved per-call from the user's chosen provider (getAIClient),
// so there is no module-level client here.

/** Goals past their day that are not there yet, as their cards count them. */
const overdueGoalCount = (userGoals: any[], now: Date): number =>
  userGoals.filter((g) => computeGoalProgress(g, now).isOverdue).length

/** What begins an item of a list: "1.", "2)", "-" or "•", in bold or not. */
const MARK = /^(\*\*)?(\d+[.)]|[-*•–])\s+/

/** The items of a list, however a model writes one, without its marks, its bold and its introduction. */
function itemsOf(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean)
  const marked = lines.some((line) => MARK.test(line))
  const items: string[] = []
  for (const line of lines) {
    if (!marked || MARK.test(line)) items.push(line.replace(MARK, ""))
    else if (items.length > 0) items.push(`${items.pop()!.replace(/([^.!?:])\*\*$/, "$1:")} ${line}`)
  }
  return items.map((item) => item.replaceAll("**", "")).filter(Boolean)
}

export async function generateInsights(
  userSessions: any[],
  userTasks: any[],
  userGoals: any[] = [],
  userHabits: any[] = [],
  providerPref?: string | null,
) {
  const clock = await userClock()
  const t = translator(await chosenLanguage())
  const ai = getAIClient(providerPref)
  if (!ai) {
    return {
      error: isDemo() ? undefined : "AI provider not configured",
      insights: getDefaultInsights(t, clock, userSessions, userTasks, userGoals, userHabits)
    }
  }

  try {
    const completedSessions = userSessions.filter((s) => s.status === "completed")
    const totalFocusTime = completedSessions.reduce((acc, s) => {
      if (s.endTime) {
        return acc + Math.floor((new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 1000 / 60)
      }
      return acc
    }, 0)

    const activeGoals = userGoals.filter((g) => g.status === "active")

    const systemPrompt = `You are a productivity coach. Analyze the user's work patterns across their tasks, goals, and habits, and provide 3-5 specific, actionable recommendations to improve productivity. Keep each recommendation concise (1-2 sentences) and practical. Write each on a line of its own that begins with a dash, without Markdown, and nothing else.` +
      (t.language === "id" ? " Write the recommendations in Indonesian (Bahasa Indonesia)." : "")

    const userPrompt = `Based on the following data:
- Total focus sessions: ${userSessions.length}
- Completed sessions: ${completedSessions.length}
- Total focus time: ${Math.floor(totalFocusTime / 60)} hours ${totalFocusTime % 60} minutes
- Total tasks: ${userTasks.length}
- Completed tasks: ${userTasks.filter((t) => t.status === "completed").length}
- Tasks in progress: ${userTasks.filter((t) => t.status === "in-progress").length}
- Tasks pending: ${userTasks.filter((t) => t.status === "todo").length}
- Active goals: ${activeGoals.length} (overdue: ${overdueGoalCount(userGoals, clock.now)})
- Habits tracked: ${userHabits.length}

Recent sessions: ${JSON.stringify(completedSessions.slice(0, 5).map(s => ({
  type: s.type,
  duration: s.duration,
  date: format(clock.at(new Date(s.startTime)), 'yyyy-MM-dd HH:mm')
})))}

Pending tasks: ${JSON.stringify(userTasks.filter((t) => t.status !== "completed").slice(0, 5).map(t => ({
  title: t.title,
  priority: t.priority,
  status: t.status
})))}

Active goals: ${JSON.stringify(activeGoals.slice(-5).map(g => ({
  title: g.title,
  progressType: g.progressType,
  status: g.status
})))}

Habits: ${JSON.stringify(userHabits.slice(0, 5).map(h => {
  const s = habitStatsAt(clock, h as Habit)
  return { name: h.name, streak: s.currentStreak, streakUnit: s.streakUnit, doneToday: s.todayDone }
}))}

Provide 3-5 specific, actionable recommendations to improve productivity.`

    const said = await ask(ai, {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      most: 1500,
      insights: true,
    })

    const insights = said?.content || ""

    const bulletPoints = itemsOf(insights).slice(0, 5)

    return {
      insights: bulletPoints.length > 0
        ? bulletPoints
        : getDefaultInsights(t, clock, userSessions, userTasks, userGoals, userHabits)
    }
  } catch (error) {
    console.error("AI insights error:", error)
    return {
      error: error instanceof AITrouble ? error.message : "Failed to generate AI insights",
      insights: getDefaultInsights(t, clock, userSessions, userTasks, userGoals, userHabits)
    }
  }
}

function getDefaultInsights(
  t: Translator,
  clock: UserClock,
  userSessions: any[],
  userTasks: any[],
  userGoals: any[] = [],
  userHabits: any[] = [],
) {
  const insights = []

  const completedTasks = userTasks.filter((t) => t.status === "completed").length
  const pendingTasks = userTasks.filter((t) => t.status !== "completed").length

  if (pendingTasks > 10) {
    insights.push(`💡 ${t("Consider breaking down large tasks into smaller, manageable chunks to reduce overwhelm.")}`)
  }

  const highPriorityTasks = userTasks.filter((t) => t.priority === "high" && t.status !== "completed")
  if (highPriorityTasks.length > 3) {
    insights.push(`🎯 ${t("Focus on completing high-priority tasks first. Consider using the Eisenhower Matrix.")}`)
  }

  const completedSessions = userSessions.filter((s) => s.status === "completed")
  if (completedSessions.length > 0) {
    insights.push(`✅ ${t("Great job staying consistent! Try to maintain your current work schedule.")}`)
  } else {
    insights.push(`🚀 ${t("Start with short 25-minute Pomodoro sessions to build momentum.")}`)
  }

  // Goal-derived nudges.
  const overdueGoals = overdueGoalCount(userGoals, clock.now)
  if (overdueGoals > 0) {
    insights.push(`⏰ ${t.count(overdueGoals, "You have 1 goal past their target date — review and reschedule or push them forward.", "You have {n} goals past their target date — review and reschedule or push them forward.")}`)
  } else if (userGoals.some((g) => g.status === "active")) {
    insights.push(`🎯 ${t("Break each active goal into concrete next-step tasks to keep momentum going.")}`)
  }

  // Habit-derived nudges: celebrate a streak, or flag habits still open today.
  // Compute stats once per habit, then derive both signals from that.
  const habitStats = userHabits.map((h) => habitStatsAt(clock, h as Habit))
  // Track the top streak WITH its unit — weekly habits count in weeks, not days.
  let bestStreak = 0
  let bestStreakUnit: "day" | "week" = "day"
  for (const s of habitStats) {
    if (s.currentStreak > bestStreak) {
      bestStreak = s.currentStreak
      bestStreakUnit = s.streakUnit
    }
  }
  const pendingHabitsToday = habitStats.filter((s) => !s.todayDone).length
  if (bestStreak >= 3) {
    insights.push(`🔥 ${t(bestStreakUnit === "week" ? "You're on a {n}-week habit streak — keep it alive today!" : "You're on a {n}-day habit streak — keep it alive today!", { n: bestStreak })}`)
  } else if (pendingHabitsToday > 0) {
    insights.push(`📅 ${t.count(pendingHabitsToday, "1 habit still need a check-in today.", "{n} habits still need a check-in today.")}`)
  }

  if (userTasks.length === 0) {
    insights.push(`📝 ${t("Create your first task to get started with tracking your productivity!")}`)
  }

  if (insights.length === 0) {
    insights.push(`💪 ${t("Keep up the good work! Regular task management helps maintain productivity.")}`)
  }

  return insights.slice(0, 5)
}
