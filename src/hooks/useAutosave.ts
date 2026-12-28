"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { answered } from "@/lib/answered"
import { sayError } from "@/lib/note"

/** Long enough to finish a word. */
const PAUSE = 800

/**
 * Saves a form while it is filled in: what is different from what was last saved, a
 * moment after the last change, and never two at once.
 */
export function useAutosave<T extends object>(
  values: T,
  save: (changed: Partial<T>) => Promise<{ error?: string }>,
) {
  const [state, setState] = useState<"saved" | "waiting" | "saving" | "failed">("saved")
  const [error, setError] = useState("")
  const saved = useRef(values)
  const now = useRef(values)
  now.current = values
  const send = useRef(save)
  send.current = save
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const underWay = useRef<Promise<boolean> | null>(null)
  const gone = useRef(false)

  /** Null when there is nothing to save. */
  const changed = useCallback(() => {
    const keys = (Object.keys(now.current) as (keyof T)[]).filter(
      (key) => JSON.stringify(now.current[key]) !== JSON.stringify(saved.current[key]),
    )
    return keys.length ? (Object.fromEntries(keys.map((key) => [key, now.current[key]])) as Partial<T>) : null
  }, [])

  /** Save now. Says whether all of it is saved. */
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current)
    while (underWay.current) await underWay.current
    const part = changed()
    if (!part) {
      setState("saved")
      setError("")
      return true
    }
    setState("saving")
    underWay.current = answered(send.current(part)).then(({ error }) => {
      underWay.current = null
      setError(error ?? "")
      if (error && gone.current) sayError(`Your last change was not saved. ${error}`)
      if (error) setState("failed")
      else saved.current = { ...saved.current, ...part }
      return !error
    })
    return (await underWay.current) && flush() // with what was changed meanwhile
  }, [changed])

  const written = JSON.stringify(values)
  useEffect(() => {
    if (!changed()) {
      setState((s) => (s === "saving" ? s : "saved"))
      return
    }
    setState((s) => (s === "saving" ? s : "waiting"))
    timer.current = setTimeout(flush, PAUSE)
    return () => clearTimeout(timer.current)
  }, [written, changed, flush])

  useEffect(() => {
    gone.current = false
    const onOnline = () => void flush()
    const onLeave = (e: BeforeUnloadEvent) => {
      if (changed()) e.preventDefault()
    }
    window.addEventListener("online", onOnline)
    window.addEventListener("beforeunload", onLeave)
    return () => {
      window.removeEventListener("online", onOnline)
      window.removeEventListener("beforeunload", onLeave)
      // Another task was opened, or another page.
      gone.current = true
      if (!underWay.current) void flush() // it goes on by itself with what is left
    }
  }, [changed, flush])

  return { state, error, flush }
}
