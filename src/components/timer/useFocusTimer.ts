"use client"

import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react"
import { cancelSession, completeSession, startSession } from "@/app/actions/sessions"
import { answered } from "@/lib/answered"
import type { UserSettings } from "@/lib/userSettings"
import { dispatchTaskUpdate } from "@/lib/taskEvents"
import { clientT } from "@/lib/i18n/client"

export type TimerType = "pomodoro" | "short-break" | "long-break"

/** How long a session of this kind is, in minutes. */
export function lengthOf(type: TimerType, settings: UserSettings): number {
  if (type === "pomodoro") return settings.focusMin
  return type === "short-break" ? settings.shortBreakMin : settings.longBreakMin
}

export const TIMER_LABELS: Record<TimerType, string> = {
  pomodoro: "Focus Time",
  "short-break": "Short Break",
  "long-break": "Long Break",
}

/**
 * The session under way, as this browser keeps it.
 *
 * In localStorage rather than in a component, so that it outlives the page. The
 * timer used to live in the memory of /timer: a click on "Tasks" lost it, and its
 * row stayed "running" for good. And what is kept is when it ENDS, not how much is
 * left: a background tab gets to count once a minute, a sleeping laptop not at all.
 */
export interface ActiveTimer {
  sessionId: string
  type: TimerType
  task: { id: string; title: string } | null
  /** In minutes, as it was when it started. A session from before there was a choice has none. */
  length?: number
  /** Epoch ms. Null while paused. */
  endsAt: number | null
  /** What was left when it was paused, in ms. */
  left: number
  /** Over, and one tab has rung. Still here means the server has not heard yet. */
  rang?: boolean
}

/** Said while the server has yet to hear that a session is over. */
export const SAVING = "Saving…"

/** Per account: two people can share a browser. */
const keyOf = (userId: string) => `focus-timer:${userId}`

/** Browsers tell the OTHER tabs when localStorage changes. This tells this one. */
const CHANGED = "focus-timer-changed"

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange)
  window.addEventListener(CHANGED, onChange)
  return () => {
    window.removeEventListener("storage", onChange)
    window.removeEventListener(CHANGED, onChange)
  }
}

function parse(raw: string | null): ActiveTimer | null {
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function write(userId: string, timer: ActiveTimer | null) {
  if (timer) localStorage.setItem(keyOf(userId), JSON.stringify(timer))
  else localStorage.removeItem(keyOf(userId))
  window.dispatchEvent(new Event(CHANGED))
}

/** Not per page: the answer can take longer than a look at another one. */
let starting = false

/** The timer of this browser, shared by every page and tab that asks for it. */
export function useFocusTimer(userId: string) {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(keyOf(userId)), () => null)
  const timer = useMemo(() => parse(raw), [raw])
  const [error, setError] = useState<string | null>(null)
  const [, nextSecond] = useReducer((n: number) => n + 1, 0)

  const msLeft = !timer ? 0 : timer.endsAt === null ? timer.left : Math.max(0, timer.endsAt - Date.now())

  // After every render: wake up when the figure on screen is next due to change.
  useEffect(() => {
    if (!timer?.endsAt || msLeft === 0) return
    const id = setTimeout(nextSecond, msLeft % 1000 || 1000)
    return () => clearTimeout(id)
  })

  const start = async (type: TimerType, length: number, task: ActiveTimer["task"]) => {
    if (starting) return // the second half of a double click
    starting = true
    setError(null)
    const result = await answered(startSession(task?.id ?? null, type, length * 60))
    starting = false
    if ("session" in result && result.session) {
      write(userId, {
        sessionId: result.session.id,
        type,
        task,
        length,
        endsAt: Date.now() + length * 60_000,
        left: 0,
      })
    } else {
      setError(result.error ?? "Failed to start session")
    }
  }

  const pause = () => {
    if (timer?.endsAt) write(userId, { ...timer, endsAt: null, left: Math.max(0, timer.endsAt - Date.now()) })
  }

  const resume = () => {
    if (timer) write(userId, { ...timer, endsAt: Date.now() + timer.left })
  }

  /** End it early. It does not count. */
  const stop = () => {
    if (!timer) return
    write(userId, null)
    // Over for the user either way. If the server cannot be told, it closes the row
    // itself in the end.
    cancelSession(timer.sessionId).catch(() => {})
  }

  return { timer, secondsLeft: Math.ceil(msLeft / 1000), error, start, pause, resume, stop }
}

/**
 * Called when `timer` is over, by every tab that has it.
 *
 * Returns what there is to tell the user, and whether that is the end of it. It is
 * not if another tab is seeing to it, or if the server does not know of it yet and
 * this has to be tried again.
 */
export async function finish(userId: string, timer: ActiveTimer): Promise<{ over: boolean; said: string }> {
  const goesOn = { over: false, said: SAVING }
  // Another tab may have paused, ended or finished it, and this one not know yet.
  const isCurrent = () => localStorage.getItem(keyOf(userId)) === JSON.stringify(timer)
  if (!isCurrent()) return goesOn
  if (!timer.rang) {
    timer = { ...timer, rang: true }
    write(userId, timer)
    chime()
  }

  const { error, final, outdated }: { error?: string; final?: boolean; outdated?: boolean } = await answered(
    completeSession(timer.sessionId, userId),
  )
  if (outdated) return { over: false, said: clientT()("Reload the page to save it") }
  if (error && !final) return goesOn
  if (!isCurrent()) return goesOn
  write(userId, null)
  if (timer.task) dispatchTaskUpdate("task-updated") // time spent is shown on the task

  if (error) return { over: true, said: clientT()("This session was not counted: {error}", { error: clientT().said(error) }) }
  return { over: true, said: clientT()(timer.type === "pomodoro" ? "Focus time is over" : "Break is over") }
}

function chime() {
  if (!("AudioContext" in window)) return
  try {
    const audioContext = new AudioContext()
    const oscillator = audioContext.createOscillator()
    const gainNode = audioContext.createGain()

    oscillator.connect(gainNode)
    gainNode.connect(audioContext.destination)

    oscillator.frequency.value = 800
    oscillator.type = "sine"

    gainNode.gain.setValueAtTime(0.3, audioContext.currentTime)
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.5)

    oscillator.onended = () => audioContext.close()
    oscillator.start(audioContext.currentTime)
    oscillator.stop(audioContext.currentTime + 0.5)
  } catch (error) {
    console.error("Could not play sound:", error)
  }
}

export function formatTime(seconds: number) {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`
}
