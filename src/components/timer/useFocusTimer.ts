"use client"

import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react"
import { cancelSession, completeSession, startSession } from "@/app/actions/sessions"
import { dispatchTaskUpdate } from "@/lib/taskEvents"

export type TimerType = "pomodoro" | "short-break" | "long-break"

/** Planned length, in seconds. */
export const TIMER_DURATIONS: Record<TimerType, number> = {
  pomodoro: 25 * 60,
  "short-break": 5 * 60,
  "long-break": 15 * 60,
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
  /** Epoch ms. Null while paused. */
  endsAt: number | null
  /** What was left when it was paused, in ms. */
  left: number
  /** Over, and one tab has rung. Still here means the server has not heard yet. */
  rang?: boolean
}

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

  const start = async (type: TimerType, task: ActiveTimer["task"]) => {
    if (starting) return // the second half of a double click
    starting = true
    setError(null)
    try {
      const { session, error } = await startSession(task?.id ?? null, type, TIMER_DURATIONS[type])
      if (session) {
        write(userId, {
          sessionId: session.id,
          type,
          task,
          endsAt: Date.now() + TIMER_DURATIONS[type] * 1000,
          left: 0,
        })
      } else {
        setError(error ?? "Failed to start session")
      }
    } catch {
      setError("Could not start: the server cannot be reached.")
    } finally {
      starting = false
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
 * Returns what there is to tell the user: nothing if another tab is seeing to it,
 * or if the server could not be reached and this has to be tried again.
 */
export async function finish(userId: string, timer: ActiveTimer): Promise<string | null> {
  // Another tab may have paused, ended or finished it, and this one not know yet.
  const isCurrent = () => localStorage.getItem(keyOf(userId)) === JSON.stringify(timer)
  if (!isCurrent()) return null
  if (!timer.rang) {
    timer = { ...timer, rang: true }
    write(userId, timer)
    chime()
  }

  const { error, final } = await completeSession(timer.sessionId, userId).catch(() => ({
    error: "The server cannot be reached",
    final: false,
  }))
  if (error && !final) return null
  if (!isCurrent()) return null
  write(userId, null)
  if (timer.task) dispatchTaskUpdate("task-updated") // time spent is shown on the task

  if (error) return `This session was not counted: ${error}`
  return timer.type === "pomodoro" ? "Focus time is over" : "Break is over"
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
