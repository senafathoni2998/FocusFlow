"use client"

import { useT } from "@/lib/i18n/client"

interface FocusGoalProps {
  /** Minutes of focus so far today. */
  done: number
  /** Minutes that are enough for a day, if there is such a goal. */
  goal: number | null
}

/** How far today is, and when it is enough. */
export default function FocusGoal({ done, goal }: FocusGoalProps) {
  const t = useT()
  if (!goal) return done ? <p className="text-sm text-gray-600">{t("{time} of focus today", { time: t.minutes(done) })}</p> : null

  const left = goal - done
  return (
    <div className="max-w-sm">
      <p className="text-sm text-gray-600">
        {left > 0
          ? t("{done} of {goal} focus today, {left} to go", { done: t.minutes(done), goal: t.minutes(goal), left: t.minutes(left) })
          : t("{time} of focus today. That is your goal.", { time: t.minutes(done) })}
      </p>
      <div aria-hidden="true" className="mt-1.5 h-1.5 rounded-full bg-gray-200 overflow-hidden">
        <div
          className={`h-full rounded-full ${left > 0 ? "bg-primary-600" : "bg-success-600"}`}
          style={{ width: `${Math.min(100, (done / goal) * 100)}%` }}
        />
      </div>
    </div>
  )
}
