"use client"

import { useCallback, useState } from "react"
import type { CheckIn, Habit } from "@/types/habit"
import { checkInHabit } from "@/app/actions/habits"
import { afterCheckIn, localDayKey } from "@/lib/habitStats"
import { useAheadOfServer } from "./useAheadOfServer"

const utcKey = (d: Date | string) => new Date(d).toISOString().slice(0, 10)

/** Habits from the server, and counting something for them, today or on `day`, which shows at once. */
export function useHabitCheckIn(fromServer: Habit[], say?: (error: string) => void) {
  const [habits, setHabits, settle] = useAheadOfServer(fromServer, say)
  const [busyId, setBusyId] = useState<string | null>(null)

  const checkIn = useCallback(
    (habitId: string, by: CheckIn, day = localDayKey(new Date())) => {
      setHabits((prev) =>
        prev.map((h) => {
          if (h.id !== habitId) return h
          const checkIns = [...(h.checkIns ?? [])]
          const idx = checkIns.findIndex((c) => utcKey(c.date) === day)
          const amount = afterCheckIn(checkIns[idx]?.amount ?? 0, by)
          if (idx >= 0) {
            if (amount <= 0) checkIns.splice(idx, 1)
            else checkIns[idx] = { ...checkIns[idx], amount }
          } else if (amount > 0) {
            // Kept as midnight in UTC of the day it is here.
            checkIns.push({ id: `optim-${day}`, date: `${day}T00:00:00.000Z`, amount })
          }
          return { ...h, checkIns }
        }),
      )

      setBusyId(habitId)
      settle(checkInHabit({ habitId, date: day, ...by })).then(() => setBusyId(null))
    },
    [setHabits, settle],
  )

  return { habits, setHabits, settle, checkIn, busyId, setBusyId }
}
