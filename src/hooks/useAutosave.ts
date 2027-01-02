"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { answered } from "@/lib/answered"
import { sayError } from "@/lib/note"
import { clientT } from "@/lib/i18n/client"

/** Long enough to finish a word. */
const PAUSE = 800

/**
 * Saves a form while it is filled in: what is different from what was last saved, a
 * moment after the last change, and never two at once.
 *
 * `whole` is the same with what is only half typed, such as a tag. That is not to be
 * saved on the way, but it is when the form is left.
 */
export function useAutosave<T extends object>(
  values: T,
  save: (changed: Partial<T>) => Promise<{ error?: string }>,
  whole: T = values,
) {
  const [state, setState] = useState<"saved" | "waiting" | "saving" | "failed">("saved")
  const [error, setError] = useState("")
  const saved = useRef(values)
  const now = useRef(values)
  now.current = values
  const atEnd = useRef(whole)
  atEnd.current = whole
  const send = useRef(save)
  send.current = save
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const underWay = useRef<Promise<boolean> | null>(null)
  const gone = useRef(false)

  /** Null when there is nothing to save. */
  const changed = useCallback((given = now.current) => {
    const keys = (Object.keys(given) as (keyof T)[]).filter(
      (key) => JSON.stringify(given[key]) !== JSON.stringify(saved.current[key]),
    )
    return keys.length ? (Object.fromEntries(keys.map((key) => [key, given[key]])) as Partial<T>) : null
  }, [])

  /** Whether there is anything here that the server does not have. */
  const isUnsaved = useCallback(() => !!underWay.current || !!changed(atEnd.current), [changed])

  /** Let go of what could not be saved. */
  const drop = useCallback(() => {
    saved.current = atEnd.current
    now.current = atEnd.current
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
      if (error && gone.current) sayError(clientT()("Your last change was not saved. {error}", { error: clientT().said(error) }))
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
      if (changed(atEnd.current)) e.preventDefault()
    }
    window.addEventListener("online", onOnline)
    window.addEventListener("beforeunload", onLeave)
    return () => {
      window.removeEventListener("online", onOnline)
      // Another task was opened, or another page.
      gone.current = true
      now.current = atEnd.current
      const sent = async () => {
        if (!underWay.current) await flush()
        while (underWay.current) await underWay.current // it goes on by itself with what is left
      }
      // Until then closing the tab would still lose it.
      void sent().finally(() => window.removeEventListener("beforeunload", onLeave))
    }
  }, [changed, flush])

  return { state, error, flush, drop, isUnsaved }
}
