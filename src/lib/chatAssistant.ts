import { getTasks } from "@/app/actions/tasks"
import { getGoals } from "@/app/actions/goals"
import { getHabits } from "@/app/actions/habits"
import { computeHabitStats } from "@/lib/habitStats"
import { isTerminalStatus } from "@/lib/taskConstants"
import { matchesHorizonSmart } from "@/lib/taskFilters"
import type { Habit } from "@/types/habit"
import type { Task } from "@/types/task"
import { clientT } from "@/lib/i18n/client"

/**
 * Suggest quick actions based on the user's tasks, goals, and habits. Each source
 * is fetched defensively (falling back to an empty list) so one failing read can't
 * blank the whole suggestion strip. Task-derived chips come first (preserving the
 * original ordering), then a goal and a habit chip, capped at 3.
 */
export async function getSuggestedActions(): Promise<string[]> {
  const [tasksRaw, goalsRaw, habitsRaw] = await Promise.all([
    Promise.resolve(getTasks()).catch(() => []),
    Promise.resolve(getGoals()).catch(() => []),
    Promise.resolve(getHabits()).catch(() => []),
  ])

  const tasks = tasksRaw ?? []
  const goals = goalsRaw ?? []
  const habits = habitsRaw ?? []
  const suggestions: string[] = []
  const t = clientT()

  const openTasks = tasks.filter(task => !isTerminalStatus(task.status))

  const highPriorityTasks = openTasks.filter(task => task.priority === "high")
  if (highPriorityTasks.length > 0) {
    suggestions.push(t("Show my high priority tasks"))
  }

  const now = new Date()
  const overdueTasks = openTasks.filter(task => matchesHorizonSmart(task as Task, "overdue", now))
  if (overdueTasks.length > 0) {
    suggestions.push(t.count(overdueTasks.length, "Show my {n} overdue task", "Show my {n} overdue tasks"))
  }

  if (openTasks.length > 5) {
    suggestions.push(t("Help me prioritize my tasks"))
  }

  if (tasks.length === 0) {
    suggestions.push(t("Create my first task"))
  }

  // Goal chip: only when there's an active goal to talk about.
  if (goals.some(g => g.status === "active")) {
    suggestions.push(t("Show my goals progress"))
  }

  // Habit chip: only when a habit still needs today's check-in.
  if (habits.some(h => !computeHabitStats(h as Habit).todayDone)) {
    suggestions.push(t("Check in my habits"))
  }

  if (suggestions.length === 0) {
    suggestions.push(t("Show all my tasks"), t("Create a new task"))
  }

  return suggestions.slice(0, 3)
}
