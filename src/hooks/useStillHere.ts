"use client"

import { useEffect, useRef } from "react"

/**
 * Whether the component is still on the page, to be asked after a wait. A form whose
 * answer comes once it was closed would otherwise close the one opened after it.
 */
export function useStillHere() {
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  return here
}
