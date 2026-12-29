"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { answered } from "@/lib/answered"
import { clientT } from "@/lib/i18n/client"

const inAlert = (error: string) => alert(clientT().said(error))

/**
 * Rows from the server on which a change shows before the server has it. When the
 * change fails they go back to what the server last sent, and the user hears why.
 */
export function useAheadOfServer<T>(fromServer: T[], say: (error: string) => void = inAlert) {
  const router = useRouter()
  const [rows, setRows] = useState(fromServer)
  const saved = useRef(fromServer)

  useEffect(() => {
    saved.current = fromServer
    setRows(fromServer)
  }, [fromServer])

  /** See a change through that is already in the rows. Says whether it went well. */
  const settle = useCallback(
    async (change: Promise<{ success?: boolean; error?: string }>, { refresh = true } = {}) => {
      const res = await answered(change)
      if (res.error) {
        setRows(saved.current)
        say(res.error)
      }
      if (!("unreachable" in res) && (refresh || res.error)) router.refresh()
      return !res.error
    },
    [router, say],
  )

  return [rows, setRows, settle] as const
}
