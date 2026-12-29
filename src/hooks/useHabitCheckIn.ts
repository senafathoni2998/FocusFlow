"use client"

import { useCallback, useState } from "react"
import type { Habit } from "@/types/habit"
import { checkInHabit } from "@/app/actions/habits"
import { localDayKey } from "@/lib/habitStats"
import { useAheadOfServer } from "./useAheadOfServer"

const utcKey = (d: Date | string) => new Date(d).toISOString().slice(0, 10)

/** Habits from the server, and ticking them off for today, which shows at once. */
export function useHabitCheckIn(fromServer: Habit[], say?: (error: string) => void) {
  const [habits, setHabits, settle] = useAheadOfServer(fromServer, say)
  const [busyId, setBusyId] = useState<string | null>(null)

  const checkIn = useCallback(
    (habitId: string, delta: number) => {
      const day = localDayKey(new Date()) // kept as midnight in UTC of the day it is here
      setHabits((prev) =>
        prev.map((h) => {
          if (h.id !== habitId) return h
          const checkIns = [...(h.checkIns ?? [])]
          const idx = checkIns.findIndex((c) => utcKey(c.date) === day)
          if (idx >= 0) {
            const amt = Math.max(0, checkIns[idx].amount + delta)
            if (amt <= 0) checkIns.splice(idx, 1)
            else checkIns[idx] = { ...checkIns[idx], amount: amt }
          } else if (delta > 0) {
            checkIns.push({ id: `optim-${day}`, date: `${day}T00:00:00.000Z`, amount: delta })
          }
          return { ...h, checkIns }
        }),
      )

      setBusyId(habitId)
      settle(checkInHabit({ habitId, date: day, delta })).then(() => setBusyId(null))
    },
    [setHabits, settle],
  )

  return { habits, setHabits, settle, checkIn, busyId, setBusyId }
}
