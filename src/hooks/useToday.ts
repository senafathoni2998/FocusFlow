"use client"

import { useEffect, useState } from "react"
import { localDayKey } from "@/lib/habitStats"

/**
 * The day it is here, such as "2026-12-28", and the next one once it is over: a page
 * can stay open for days. Null until it is mounted, because the server has a clock of
 * its own.
 */
export function useToday() {
  const [today, setToday] = useState<string | null>(null)

  useEffect(() => {
    const look = () =>
      setToday((shown) =>
        // Not under an open dialog. A card that leaves its list takes that along, with
        // all that was typed into it.
        shown && document.querySelector('[role="dialog"]') ? shown : localDayKey(new Date()),
      )
    look()
    const id = setInterval(look, 60_000)
    document.addEventListener("visibilitychange", look) // timers rest while a laptop sleeps
    return () => {
      clearInterval(id)
      document.removeEventListener("visibilitychange", look)
    }
  }, [])

  return today
}
