"use client"

import { useEffect, useState } from "react"
import type { CheckIn, Habit } from "@/types/habit"
import { computeHabitStats } from "@/lib/habitStats"
import HabitAmount from "./HabitAmount"
import HabitCheckIn from "./HabitCheckIn"
import { useT } from "@/lib/i18n/client"

interface HabitRowProps {
  habit: Habit
  /** For today, unless it says another day. */
  onCheckIn: (by: CheckIn, day?: string) => void
  onEdit: () => void
  onDelete: () => void
  onOpenDetail: () => void
  busy?: boolean
}

export default function HabitRow({ habit, onCheckIn, onEdit, onDelete, onOpenDetail, busy }: HabitRowProps) {
  const t = useT()
  // "Today"-relative stats depend on the local clock, which the server (UTC)
  // can't know — compute them only after mount so SSR and hydration agree.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  const stats = computeHabitStats(habit)
  const isWeekly = habit.frequencyType === "weekly"

  const currentStreak = mounted ? stats.currentStreak : 0
  const todayAmount = mounted ? stats.todayAmount : 0
  const monthlyRate = mounted ? stats.monthlyRate : 0
  const weeklyProgress = mounted ? stats.weeklyProgress : 0
  const todayDone = mounted && stats.todayDone

  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 bg-white rounded-lg border border-gray-200 p-3 hover:shadow-sm transition">
      <span className="text-2xl" aria-hidden="true">
        {habit.icon}
      </span>

      <div className="flex-1 min-w-0">
        <button
          type="button"
          onClick={onOpenDetail}
          className="font-medium text-gray-900 break-words text-left hover:text-primary-700 hover:underline block max-w-full"
        >
          {habit.name}
        </button>
        <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-3 gap-y-0.5">
          {/* Streak unit is frequency-derived (clock-free), so it's safe before mount. */}
          <span className="tabular-nums">🔥 {t(stats.streakUnit === "week" ? "{n}w" : "{n}d", { n: currentStreak })}</span>
          {isWeekly && (
            <span className="tabular-nums">{t("{done}/{target} this week", { done: weeklyProgress, target: habit.weeklyTarget })}</span>
          )}
          {habit.goalType === "amount" && (
            <HabitAmount habit={habit} amount={todayAmount} day={stats.day} onCheckIn={onCheckIn} />
          )}
          <span className="text-gray-400 tabular-nums">{t("{n}% this month", { n: monthlyRate })}</span>
        </div>
      </div>

      <HabitCheckIn
        habit={habit}
        todayAmount={todayAmount}
        todayDone={todayDone}
        onCheckIn={onCheckIn}
        waiting={!mounted}
        busy={busy}
      />

      {/* On a phone on a line of their own, and high enough for a finger. */}
      <div className="flex gap-3 sm:gap-2 basis-full sm:basis-auto justify-end -mb-2 sm:mb-0 text-sm">
        <button type="button" onClick={onEdit} className="px-1 py-2 sm:p-0 text-primary-600 hover:text-primary-800">
          {t("Edit")}
        </button>
        <button type="button" onClick={onDelete} className="px-1 py-2 sm:p-0 text-danger-600 hover:text-danger-800">
          {t("Delete")}
        </button>
      </div>
    </div>
  )
}
