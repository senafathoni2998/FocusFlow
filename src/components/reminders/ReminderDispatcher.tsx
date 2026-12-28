"use client"

import { useEffect, useRef, useState } from "react"
import { getDueReminders, markRemindersDispatched } from "@/app/actions/reminders"
import { openTask } from "@/lib/openTask"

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
const BANNER_TTL_MS = 15_000
/** Cap the visible stack; the container is fixed and bottom-anchored, so extras
 *  are clipped past the top of the viewport and become unreachable. */
const MAX_BANNERS = 5

interface FiredReminder {
  id: string
  title: string
  taskId?: string
}

function showBrowserNotification({ title, taskId }: FiredReminder) {
  if (typeof window === "undefined" || !("Notification" in window)) return
  if (Notification.permission !== "granted") return
  try {
    const shown = new Notification("FocusFlow reminder", { body: title })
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
  const [banners, setBanners] = useState<FiredReminder[]>([])
  // Reminders already handled this session, so overlapping polls can't double-fire.
  const firedRef = useRef<Set<string>>(new Set())
  const pollingRef = useRef(false)

  const dismiss = (id: string) => setBanners((prev) => prev.filter((b) => b.id !== id))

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

        const fresh = due.filter((r) => !firedRef.current.has(r.id))
        if (fresh.length === 0) return

        const freshIds = fresh.map((r) => r.id)
        freshIds.forEach((id) => firedRef.current.add(id))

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
          freshIds.forEach((id) => firedRef.current.delete(id))
          return
        }

        const shown: FiredReminder[] = fresh.map((r) => ({
          id: r.id,
          title: r.task?.title ?? "Task",
          taskId: r.task?.id,
        }))
        shown.forEach(showBrowserNotification)
        // Keep only the most recent few on screen. The stack is bottom-anchored and
        // fixed, so anything beyond a handful is clipped past the top of the
        // viewport and can be neither read nor dismissed.
        setBanners((prev) => [...prev, ...shown].slice(-MAX_BANNERS))
        shown.forEach((r) =>
          setTimeout(() => setBanners((prev) => prev.filter((b) => b.id !== r.id)), BANNER_TTL_MS)
        )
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
      className="fixed bottom-6 mb-[var(--dock,0px)] left-6 z-[60] flex flex-col gap-2 w-80 max-w-[calc(100vw-7rem)]"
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
            <p className="text-sm font-semibold text-gray-900">Reminder</p>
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
          </div>
          <button
            type="button"
            onClick={() => dismiss(b.id)}
            aria-label="Dismiss reminder"
            className="text-gray-400 hover:text-gray-600 leading-none"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}
