"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import type { Task } from "@/types/task"
import { answered } from "@/lib/answered"
import { dispatchTaskUpdate } from "@/lib/taskEvents"

/** What is different about a task, all of it to put one back, or null when it goes. */
type Patch = Partial<Task> | null

/**
 * Tasks from the server, under the changes that its rows do not have yet.
 *
 * Several can be on their way: people tick off three in a row, and the answer to the
 * first brings the rows from before the second. (`useAheadOfServer` starts over from
 * every answer, so there the second would be back for a moment.)
 */
export function useTaskChanges(fromServer: Task[], say: (error: string) => void) {
  const [ahead, setAhead] = useState<Record<string, { patch: Patch; settled: boolean }>>({})

  // New rows have all that was settled before them.
  useEffect(() => {
    setAhead((prev) => Object.fromEntries(Object.entries(prev).filter(([, change]) => !change.settled)))
  }, [fromServer])

  const tasks = useMemo(() => {
    const known = new Set(fromServer.map((t) => t.id))
    const back = Object.values(ahead).flatMap(({ patch }) =>
      patch?.id && !known.has(patch.id) ? [patch as Task] : [],
    )
    const rows = fromServer.flatMap((t) => {
      const change = ahead[t.id]
      if (!change) return [t]
      return change.patch ? [{ ...t, ...change.patch }] : []
    })
    return [...rows, ...back]
  }, [fromServer, ahead])

  /** Show a change that was just asked for, and see it through. */
  const change = useCallback(
    async <R extends { error?: string }>(patches: Record<string, Patch>, asked: Promise<R>) => {
      const mine = Object.fromEntries(
        Object.entries(patches).map(([id, patch]) => [id, { patch, settled: false }]),
      )
      setAhead((prev) => ({ ...prev, ...mine }))

      const res = await answered(asked)
      setAhead((prev) => {
        const next = { ...prev }
        for (const id in mine) {
          if (next[id] !== mine[id]) continue // changed once more since
          if (res.error) delete next[id]
          else next[id] = { ...mine[id], settled: true }
        }
        return next
      })
      if (res.error) say(res.error)
      // For the page itself, which is to listen (useTaskUpdates), and for an open task.
      if (!("unreachable" in res)) dispatchTaskUpdate("task-updated")
      return res
    },
    [say],
  )

  return { tasks, change }
}
