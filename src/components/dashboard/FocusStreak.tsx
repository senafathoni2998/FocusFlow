"use client"

import { useEffect, useState } from "react"
import { computeFocusStats } from "@/lib/focusStats"
import { useToday } from "@/hooks/useToday"
import { useT } from "@/lib/i18n/client"

interface FocusStreakProps {
  /** Completed-pomodoro start times (ISO). If omitted, the component fetches
   *  them from /api/analytics itself (used on the timer page). */
  starts?: string[]
  variant?: "card" | "compact"
}

export default function FocusStreak({ starts, variant = "card" }: FocusStreakProps) {
  // The streak buckets by LOCAL day, so it must be computed after mount — the
  // server render would use a different timezone and mismatch on hydration. And again
  // at midnight, when "today" is another day.
  const t = useT()
  const mounted = useToday() !== null
  const hasStarts = !!starts
  const [fetched, setFetched] = useState<string[] | null>(null)

  useEffect(() => {
    if (hasStarts) return
    let cancelled = false
    fetch("/api/analytics")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled && j && Array.isArray(j.focusSessionStarts)) setFetched(j.focusSessionStarts)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [hasStarts])

  const data = starts ?? fetched
  const stats = mounted && data ? computeFocusStats(data) : null
  const current = stats?.currentStreak ?? 0
  const best = stats?.bestStreak ?? 0
  const today = stats?.todayCount ?? 0

  if (variant === "compact") {
    // None is nothing to cheer about, and may only mean that it could not be asked for.
    if (!current) return null
    return (
      <div
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-warning-700"
        aria-label={t("Focus streak: {n} days", { n: current })}
      >
        <span aria-hidden="true">🔥</span>
        <span>{t("{n}-day focus streak", { n: current })}</span>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-lg shadow-sm border-2 border-warning-200 bg-warning-50 p-6 flex items-center gap-4">
      <span className="text-4xl" aria-hidden="true">
        🔥
      </span>
      <div>
        <div className="text-2xl font-bold text-gray-900" suppressHydrationWarning>
          {mounted ? t("{n}-day focus streak", { n: current }) : "—"}
        </div>
        <div className="text-sm text-gray-600" suppressHydrationWarning>
          {mounted
            ? `${t.count(best, "Best: 1 day", "Best: {n} days")} · ${t.count(today, "1 pomodoro today", "{n} pomodoros today")}`
            : " "}
        </div>
      </div>
    </div>
  )
}
