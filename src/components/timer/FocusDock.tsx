"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { finish, formatTime, SAVING, TIMER_LABELS, useFocusTimer } from "./useFocusTimer"
import { useT } from "@/lib/i18n/client"

/** How long to wait before telling the server again that a session is over. */
const RETRY_MS = 15_000

/**
 * The focus session on every page, and the one place that sees it through to the
 * end. It is in the layout, so it is there whichever page is open.
 */
export default function FocusDock({ userId }: { userId: string }) {
  const t = useT()
  const { timer, secondsLeft, pause, resume } = useFocusTimer(userId)
  const [notice, setNotice] = useState<string | null>(null)
  const [saving, setSaving] = useState(SAVING)
  const [attempt, setAttempt] = useState(0)
  const onTimerPage = usePathname() === "/timer"

  useEffect(() => {
    if (timer && !timer.rang) setNotice(null) // about the one before
  }, [timer])

  // Asked of the clock every second. One long wait for the end would not do: it
  // stands still while a laptop sleeps, and goes on for as long after it wakes up.
  const over = !!timer?.endsAt && secondsLeft === 0

  useEffect(() => {
    if (!timer || !over) return
    const id = setTimeout(
      async () => {
        const { over, said } = await finish(userId, timer)
        if (over) setNotice(said)
        else {
          setSaving(said)
          setAttempt((n) => n + 1)
        }
      },
      timer.rang ? RETRY_MS : 0,
    )
    return () => clearTimeout(id)
  }, [userId, timer, over, attempt])

  if (timer ? onTimerPage && !timer.rang : !notice) return null

  return (
    // The id makes room: see --dock in globals.css.
    <section
      id="focus-dock"
      aria-label={t("Focus timer")}
      className="sticky bottom-0 z-40 bg-white border-t border-gray-200 text-gray-900"
    >
      <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center gap-4">
        {!timer ? (
          <>
            <p role="alert" className="flex-1 min-w-0 truncate font-medium">
              {t.said(notice ?? "")}
            </p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="px-3 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition"
            >
              {t("Dismiss")}
            </button>
          </>
        ) : (
          <>
            <Link href="/timer" className="flex-1 min-w-0 flex items-center gap-4">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  timer.type === "pomodoro" ? "text-primary-700" : "text-success-700"
                }`}
              >
                {formatTime(secondsLeft)}
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block truncate font-medium">
                  {(timer.type === "pomodoro" && timer.task?.title) || t(TIMER_LABELS[timer.type])}
                </span>
                <span className="block text-sm text-gray-600">
                  {timer.rang
                    ? t.said(saving)
                    : timer.endsAt
                      ? t("Ends at {time}", { time: new Date(timer.endsAt).toLocaleTimeString(t.locale ?? [], { hour: "2-digit", minute: "2-digit" }) })
                      : t("Paused")}
                </span>
              </span>
            </Link>
            {!timer.rang && (
              <button
                type="button"
                onClick={timer.endsAt ? pause : resume}
                className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium"
              >
                {t(timer.endsAt ? "Pause" : "Resume")}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  )
}
