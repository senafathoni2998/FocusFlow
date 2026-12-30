"use client"

import { useEffect, useRef, useState } from "react"
import { addDays } from "date-fns"
import { getDueReminders, markRemindersDispatched, snoozeReminder } from "@/app/actions/reminders"
import { answered } from "@/lib/answered"
import { openTask } from "@/lib/openTask"
import { clientT, useT } from "@/lib/i18n/client"

/**
 * Delivers reminders while the app is open in a browser tab (the no-infra
 * channel): it polls the "due" query, shows a browser Web Notification (if the
 * user granted permission) plus an in-app banner, then marks them dispatched so
 * each fires exactly once.
 *
 * STILL THE DEFAULT PATH. Background Web Push now exists (Settings → Background
 * reminders), but it needs VAPID keys and a cron line, and a deployment without
 * either behaves exactly as it always has. When push IS configured its cron
 * usually claims a reminder first, so it arrives as a system notification and no
 * banner appears here — the same reminder, delivered somewhere better.
 *
 * Known limitation: with the app open in multiple tabs, a reminder can be
 * delivered in more than one of them (each tab polls independently). Fine for a
 * single-user app; cross-tab coordination is out of scope.
 */

const POLL_MS = 60_000
/** Cap the visible stack; the container is fixed and bottom-anchored, so extras
 *  are clipped past the top of the viewport and become unreachable. */
const MAX_BANNERS = 5

interface FiredReminder {
  id: string
  title: string
  taskId?: string
  /** Why it could not be put off. */
  error?: string
}

/** When it is to ring again. */
const LATER: [string, () => Date][] = [
  ["in 10 min", () => new Date(Date.now() + 10 * 60_000)],
  ["in 1 hour", () => new Date(Date.now() + 60 * 60_000)],
  ["tomorrow 9:00", () => new Date(addDays(new Date(), 1).setHours(9, 0, 0, 0))],
]

function showBrowserNotification({ title, taskId }: FiredReminder) {
  if (typeof window === "undefined" || !("Notification" in window)) return
  if (Notification.permission !== "granted") return
  try {
    const shown = new Notification(clientT()("FocusFlow reminder"), { body: title })
    shown.onclick = () => {
      window.focus()
      if (taskId) openTask(taskId)
    }
  } catch {
    // Some browsers only allow notifications via a service worker — ignore and
    // rely on the in-app banner.
  }
}

export default function ReminderDispatcher() {
  const t = useT()
  const [banners, setBanners] = useState<FiredReminder[]>([])
  // Reminders already handled this session, so overlapping polls can't double-fire.
  const firedRef = useRef<Set<string>>(new Set())
  const pollingRef = useRef(false)

  const dismiss = (id: string) => setBanners((prev) => prev.filter((b) => b.id !== id))

  const snooze = async (id: string, at: Date) => {
    const { error } = await answered<{ error?: string }>(snoozeReminder(id, at.toISOString()))
    if (error) setBanners((prev) => prev.map((b) => (b.id === id ? { ...b, error } : b)))
    else dismiss(id)
  }

  useEffect(() => {
    // Best-effort permission prompt; if blocked/denied we still show the banner.
    if (
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(() => {})
    }

    let cancelled = false

    const poll = async () => {
      if (pollingRef.current) return
      pollingRef.current = true
      try {
        const due = await getDueReminders()
        if (cancelled) return

        // By its time as well: one that was put off, here or on the phone, is to be shown again.
        const keyOf = (r: (typeof due)[number]) => `${r.id} ${new Date(r.triggerAt).getTime()}`
        const fresh = due.filter((r) => !firedRef.current.has(keyOf(r)))
        if (fresh.length === 0) return

        const freshIds = fresh.map((r) => r.id)
        fresh.forEach((r) => firedRef.current.add(keyOf(r)))

        // Claim them (mark dispatched) BEFORE surfacing anything. A failed mark —
        // whether a returned error OR a thrown rejection (offline/500/auth) — then
        // un-tracks so the next poll retries, and shows nothing (so a persistently
        // failing mark can't spam a fresh banner/notification every minute). Only a
        // successful claim shows the reminder, so it surfaces exactly once.
        let marked = false
        try {
          const res = await markRemindersDispatched(freshIds)
          marked = !(res && "error" in res && res.error)
        } catch {
          marked = false
        }
        if (cancelled) return
        if (!marked) {
          fresh.forEach((r) => firedRef.current.delete(keyOf(r)))
          return
        }

        const shown: FiredReminder[] = fresh.map((r) => ({
          id: r.id,
          title: r.task?.title ?? clientT()("Task"),
          taskId: r.task?.id,
        }))
        shown.forEach(showBrowserNotification)
        // Keep only the most recent few on screen. The stack is bottom-anchored and
        // fixed, so anything beyond a handful is clipped past the top of the
        // viewport and can be neither read nor dismissed.
        // They stay until somebody has seen them: whoever is not at the screen just then is
        // the one who has to be reminded.
        setBanners((prev) => [...prev, ...shown].slice(-MAX_BANNERS))
      } catch {
        // Transient failure — the next tick retries.
      } finally {
        pollingRef.current = false
      }
    }

    poll()
    const interval = setInterval(poll, POLL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  if (banners.length === 0) return null

  return (
    <div
      data-over-modals // so that it can be read and dismissed while a form is open
      className="fixed bottom-6 mb-[var(--dock,0px)] left-[calc(1.5rem+var(--menu,0px))] z-[60] flex flex-col gap-2 w-80 max-w-[calc(100vw-7rem)]"
    >
      {banners.map((b) => (
        <div
          key={b.id}
          role="alert"
          className="flex items-start gap-3 bg-white border border-warning-300 shadow-lg rounded-xl px-4 py-3"
        >
          <span aria-hidden="true" className="text-xl leading-none">
            🔔
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-gray-900">{t("Reminder")}</p>
            {b.taskId ? (
              <button
                type="button"
                onClick={() => {
                  dismiss(b.id)
                  openTask(b.taskId!)
                }}
                className="block max-w-full text-sm text-gray-700 truncate underline"
              >
                {b.title}
              </button>
            ) : (
              <p className="text-sm text-gray-600 truncate">{b.title}</p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-700">
              {t("Again:")}
              {LATER.map(([label, at]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => snooze(b.id, at())}
                  aria-label={t("Again {when}", { when: t(label) })}
                  className="px-2 py-1 border border-gray-300 rounded-full hover:bg-gray-100"
                >
                  {t(label)}
                </button>
              ))}
            </div>
            {b.error && <p className="mt-1 text-xs text-danger-700">{t.said(b.error)}</p>}
          </div>
          <button
            type="button"
            onClick={() => dismiss(b.id)}
            aria-label={t("Dismiss reminder")}
            className="min-w-8 p-2 -m-2 text-gray-400 hover:text-gray-600 leading-none"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}
