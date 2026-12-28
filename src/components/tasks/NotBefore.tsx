"use client"

import { useToday } from "@/hooks/useToday"
import { localDayKey } from "@/lib/habitStats"
import { shortDay, startsLater } from "@/lib/today"
import type { Task } from "@/types/task"

/** From when on a task can be done, while that is still to come. */
export default function NotBefore({ task }: { task: Task }) {
  const today = useToday()
  if (!today || !startsLater(task, today)) return null
  return <span>not before {shortDay(localDayKey(new Date(task.startDate!)))}</span>
}
