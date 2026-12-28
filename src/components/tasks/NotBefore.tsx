"use client"

import { useToday } from "@/hooks/useToday"
import { localDayKey } from "@/lib/habitStats"
import { startsLater } from "@/lib/today"
import type { Task } from "@/types/task"
import { useT } from "@/lib/i18n/client"

/** From when on a task can be done, while that is still to come. */
export default function NotBefore({ task }: { task: Task }) {
  const t = useT()
  const today = useToday()
  if (!today || !startsLater(task, today)) return null
  return <span>{t("not before {day}", { day: t.day(localDayKey(new Date(task.startDate!))) })}</span>
}
