"use client"

import type { CheckIn, Habit } from "@/types/habit"
import { useT } from "@/lib/i18n/client"
import { SIGN_FILL } from "@/components/ui/signFill"

interface HabitCheckInProps {
  habit: Habit
  todayAmount: number
  todayDone: boolean
  onCheckIn: (by: CheckIn) => void
  /** While the browser has yet to say what day it is, or the server has yet to answer. */
  waiting: boolean
  busy?: boolean
}

/** What ticks a habit off for today: one button, or two for an amount. */
export default function HabitCheckIn({ habit, todayAmount, todayDone, onCheckIn, waiting, busy }: HabitCheckInProps) {
  const t = useT()
  const fill = SIGN_FILL[habit.color] ?? SIGN_FILL.primary

  if (habit.goalType === "amount") {
    return (
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onCheckIn({ delta: -1 })}
          disabled={busy || waiting || todayAmount <= 0}
          aria-label={t("Decrease {name}", { name: habit.name })}
          className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 disabled:opacity-40 leading-none"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => onCheckIn({ delta: 1 })}
          disabled={busy}
          aria-label={t("Increase {name}", { name: habit.name })}
          className={`w-8 h-8 rounded-full text-white leading-none ${fill} disabled:opacity-50`}
        >
          +
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => onCheckIn({ delta: todayDone ? -todayAmount || -1 : 1 })}
      disabled={busy || waiting}
      aria-label={t(todayDone ? "Undo today: {name}" : "Mark done today: {name}", { name: habit.name })}
      aria-pressed={todayDone}
      className={`w-9 h-9 rounded-full flex items-center justify-center border-2 transition disabled:opacity-50 ${
        todayDone
          ? `${fill} border-transparent text-white`
          : "border-gray-300 text-transparent hover:border-gray-400"
      }`}
    >
      ✓
    </button>
  )
}
