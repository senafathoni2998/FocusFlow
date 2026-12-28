"use client"

import { useT } from "@/lib/i18n/client"

interface TaskStats {
  total: number
  todo: number
  inProgress: number
  completed: number
}

interface SessionStats {
  total: number
  completed: number
  cancelled: number
  totalMinutes: number
}

interface StatsCardsProps {
  taskStats: TaskStats
  sessionStats: SessionStats
}

export default function StatsCards({ taskStats, sessionStats }: StatsCardsProps) {
  const t = useT()
  const formatMinutes = (minutes: number) => {
    const hours = Math.floor(minutes / 60)
    const mins = minutes % 60
    return hours > 0 ? t("{h}h {m}m", { h: hours, m: mins }) : t("{m}m", { m: mins })
  }

  const cards = [
    {
      title: t("Total Focus Time"),
      value: formatMinutes(sessionStats.totalMinutes),
      icon: "⏱️",
      color: "primary",
      description: t("This period")
    },
    {
      title: t("Sessions Completed"),
      value: sessionStats.completed.toString(),
      icon: "✅",
      color: "success",
      description: t("{n} total sessions", { n: sessionStats.total })
    },
    {
      title: t("Tasks Completed"),
      value: taskStats.completed.toString(),
      icon: "📋",
      color: "primary",
      description: t("{n} in progress", { n: taskStats.inProgress })
    },
    {
      title: t("Completion Rate"),
      value: taskStats.total > 0
        ? `${Math.round((taskStats.completed / taskStats.total) * 100)}%`
        : "0%",
      icon: "📊",
      color: "warning",
      description: t("Task completion")
    }
  ]

  const colorClasses = {
    primary: "bg-primary-50 border-primary-200",
    success: "bg-success-50 border-success-200",
    warning: "bg-warning-50 border-warning-200",
    danger: "bg-danger-50 border-danger-200"
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
      {cards.map((card, index) => (
        <div
          key={index}
          className={`bg-white rounded-lg shadow-sm border-2 ${colorClasses[card.color as keyof typeof colorClasses]} p-4 sm:p-6`}
        >
          <div className="flex items-start sm:items-center justify-between gap-2 mb-2">
            <span className="text-2xl">{card.icon}</span>
            <span className="text-right text-xs text-gray-500 uppercase tracking-wide font-medium">
              {card.title}
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-gray-900 mb-1">
            {card.value}
          </div>
          <div className="text-sm text-gray-600">
            {card.description}
          </div>
        </div>
      ))}
    </div>
  )
}
