"use client"

import { useEffect, useState } from "react"
import type { Goal } from "@/types/goal"
import { computeGoalProgress } from "@/lib/goalStats"
import { useT } from "@/lib/i18n/client"
import { SIGN_FILL } from "@/components/ui/signFill"

const FILL: Record<string, string> = {
  primary: "bg-primary-500",
  success: "bg-success-500",
  warning: "bg-warning-500",
  danger: "bg-danger-500",
}

/** High enough for a finger, on a phone. */
const ACTION = "px-1 py-2 sm:p-0"

interface GoalCardProps {
  goal: Goal
  onAdjust: (delta: number) => void
  onSetStatus: (status: string) => void
  onEdit: () => void
  onDelete: () => void
  onOpenDetail: () => void
  busy?: boolean
}

export default function GoalCard({ goal, onAdjust, onSetStatus, onEdit, onDelete, onOpenDetail, busy }: GoalCardProps) {
  const t = useT()
  // The deadline countdown depends on the local clock, which the server (UTC)
  // can't know — render it only after mount so SSR and hydration agree.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const progress = computeGoalProgress(goal)
  const isNumeric = goal.progressType === "numeric"
  const isTasks = goal.progressType === "tasks"
  const isAchieved = goal.status === "achieved"
  const fill = FILL[goal.color] ?? FILL.primary
  const signFill = SIGN_FILL[goal.color] ?? SIGN_FILL.primary
  const step = isNumeric ? 1 : 10

  const metaLabel = isTasks
    ? t("{done}/{total} tasks", { done: goal.taskCompleted ?? 0, total: goal.taskTotal ?? 0 })
    : isNumeric
      ? `${t.number(goal.currentValue)}/${t.number(goal.targetValue ?? 0)} ${goal.unit ?? ""}`
      : `${progress.percent}%`

  const pace = mounted ? progress.pace : null
  /** "2 books behind", or "on pace". */
  const paceSaid = (behind: number) => {
    if (!behind) return t("on pace")
    if (isTasks) return t.count(behind, "1 task behind", "{n} tasks behind")
    if (!isNumeric) return t("{n}% behind", { n: behind })
    return goal.unit ? t("{n} {unit} behind", { n: behind, unit: goal.unit }) : t("{n} behind", { n: behind })
  }

  const deadline = () => {
    if (progress.daysRemaining === null || isAchieved || progress.isAchieved) return null
    const d = progress.daysRemaining
    if (d === 0) return <span className="text-warning-600">{t("Due today")}</span>
    if (d < 0) return <span className="text-danger-600">{t("Overdue {n}d", { n: -d })}</span>
    return <span className={d <= 7 ? "text-warning-600" : "text-gray-400"}>{t("{n}d left", { n: d })}</span>
  }

  return (
    // On a phone the buttons have a line of their own, or nothing would be left for the title.
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 bg-white rounded-lg border border-gray-200 p-3 hover:shadow-sm transition">
      <span className="w-9 shrink-0 text-2xl" aria-hidden="true">
        {goal.icon}
      </span>

      <div className="flex-1 min-w-0 basis-[calc(100%-3rem)] sm:basis-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenDetail}
            className="font-medium text-gray-900 min-w-0 break-words text-left hover:text-primary-700 hover:underline"
          >
            {goal.title}
          </button>
          {isAchieved && (
            <span className="text-xs px-1.5 py-0.5 rounded bg-success-50 text-success-700 whitespace-nowrap">
              ✓ {t("Achieved")}
            </span>
          )}
        </div>
        {goal.description && <div className="text-xs text-gray-500 truncate">{goal.description}</div>}

        <div className="relative mt-1.5 h-1.5 w-full rounded-full bg-gray-200">
          <div className={`h-full rounded-full ${fill}`} style={{ width: `${progress.percent}%` }} />
          {pace && (
            <span
              title={t("Where it would be today to be in time")}
              className="absolute -top-1 h-3.5 w-0.5 rounded bg-gray-700"
              style={{ left: `${pace.expected}%` }}
            />
          )}
        </div>

        <div className="mt-1 text-xs text-gray-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="tabular-nums">{metaLabel}</span>
          {mounted && deadline()}
          {pace && (
            <span className={pace.behind ? "text-warning-700" : "text-gray-600"}>
              {pace.behind > 0 && pace.doneBy
                ? t("{behind}, done by {day} at this pace", { behind: paceSaid(pace.behind), day: t.dayAndYear(pace.doneBy) })
                : paceSaid(pace.behind)}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 ml-11 sm:ml-0">
        {!isTasks && (
          <>
            <button
              type="button"
              onClick={() => onAdjust(-step)}
              disabled={busy}
              aria-label={t("Decrease progress")}
              className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 disabled:opacity-40 leading-none"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => onAdjust(step)}
              disabled={busy}
              aria-label={t("Increase progress")}
              className={`w-8 h-8 rounded-full text-white leading-none ${signFill} disabled:opacity-50`}
            >
              +
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => onSetStatus(isAchieved ? "active" : "achieved")}
          disabled={busy}
          aria-label={t(isAchieved ? "Reactivate" : "Mark achieved")}
          aria-pressed={isAchieved}
          className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition disabled:opacity-50 ${
            isAchieved ? `${signFill} border-transparent text-white` : "border-gray-300 text-transparent hover:border-gray-400"
          }`}
        >
          ✓
        </button>
      </div>

      <div className="flex gap-1 sm:gap-2 ml-auto text-sm">
        <button type="button" onClick={onEdit} className={`${ACTION} text-primary-600 hover:text-primary-800`}>
          {t("Edit")}
        </button>
        <button
          type="button"
          onClick={() => onSetStatus("archived")}
          disabled={busy}
          className={`${ACTION} text-gray-500 hover:text-gray-700 disabled:opacity-50`}
        >
          {t("Archive")}
        </button>
        <button type="button" onClick={onDelete} className={`${ACTION} text-danger-600 hover:text-danger-800`}>
          {t("Delete")}
        </button>
      </div>
    </div>
  )
}
