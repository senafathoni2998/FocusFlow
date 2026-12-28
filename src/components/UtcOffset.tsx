"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"

/**
 * Tells the server what time it is here: see lib/userClock.ts.
 *
 * Again on every page: the one before may have been open since before a flight.
 */
export default function UtcOffset() {
  const pathname = usePathname()

  useEffect(() => {
    const minutesAhead = -new Date().getTimezoneOffset()
    document.cookie = `utc-offset=${minutesAhead}; path=/; max-age=31536000; samesite=lax`
  }, [pathname])

  return null
}
