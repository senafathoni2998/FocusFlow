"use client"

import HabitCheckIn from "@/components/habits/HabitCheckIn"
import { useHabitCheckIn } from "@/hooks/useHabitCheckIn"
import { computeHabitStats, isScheduledDay } from "@/lib/habitStats"
import type { Habit } from "@/types/habit"
import { useT } from "@/lib/i18n/client"

interface TodayHabitsProps {
  habits: Habit[]
  /** The day it is. */
  today: string
  say: (error: string) => void
}

/** The habits of the day. */
export default function TodayHabits({ habits: fromServer, today, say }: TodayHabitsProps) {
  const t = useT()
  const { habits, checkIn, busyId } = useHabitCheckIn(fromServer, say)
  // The same on the server and here, so that both draw the same.
  const date = new Date(`${today}T00:00`)
  const due = habits.filter((h) => isScheduledDay(h, date))
  if (due.length === 0) return null

  return (
    <section aria-labelledby="today-habits">
      <h2 id="today-habits" className="font-semibold text-gray-900 mb-2">
        {t("Habits")}
      </h2>
      <ul className="bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
        {due.map((habit) => {
          const { todayAmount, todayDone, weeklyProgress } = computeHabitStats(habit, date)
          return (
            <li key={habit.id} className="flex items-center gap-3 px-3 py-2">
              <span className="text-xl" aria-hidden="true">
                {habit.icon}
              </span>
              <div className="flex-1 min-w-0">
                <span className="font-medium text-gray-900 break-words">{habit.name}</span>
                <p className="flex flex-wrap gap-x-3 text-sm text-gray-600">
                  {habit.goalType === "amount" && (
                    <span>
                      {t.number(todayAmount)}/{t.number(habit.targetAmount ?? 1)} {habit.unit}
                    </span>
                  )}
                  {habit.frequencyType === "weekly" && (
                    <span>{t("{done}/{target} this week", { done: weeklyProgress, target: habit.weeklyTarget })}</span>
                  )}
                </p>
              </div>
              <HabitCheckIn
                habit={habit}
                todayAmount={todayAmount}
                todayDone={todayDone}
                onCheckIn={(delta) => checkIn(habit.id, delta)}
                waiting={false}
                busy={busyId === habit.id}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
