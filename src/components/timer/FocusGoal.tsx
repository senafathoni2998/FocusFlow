import { formatMinutes } from "@/lib/duration"

interface FocusGoalProps {
  /** Minutes of focus so far today. */
  done: number
  /** Minutes that are enough for a day, if there is such a goal. */
  goal: number | null
}

/** How far today is, and when it is enough. */
export default function FocusGoal({ done, goal }: FocusGoalProps) {
  if (!goal) return done ? <p className="text-sm text-gray-600">{formatMinutes(done)} of focus today</p> : null

  const left = goal - done
  return (
    <div className="max-w-sm">
      <p className="text-sm text-gray-600">
        {left > 0
          ? `${formatMinutes(done)} of ${formatMinutes(goal)} focus today, ${formatMinutes(left)} to go`
          : `${formatMinutes(done)} of focus today. That is your goal.`}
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
