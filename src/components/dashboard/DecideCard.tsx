"use client"

import { useCallback } from "react"
import { useRouter } from "next/navigation"
import { updateTask } from "@/app/actions/tasks"
import MoveMenu from "@/components/today/MoveMenu"
import { useTaskChanges } from "@/hooks/useTaskChanges"
import { useTaskUpdates } from "@/hooks/useTaskUpdates"
import { localDayKey } from "@/lib/habitStats"
import { moving, undone } from "@/lib/moves"
import { sayError, showNote } from "@/lib/note"
import { openTask } from "@/lib/openTask"
import type { Undecided } from "@/lib/services/reviewService"
import type { Task } from "@/types/task"
import { useT } from "@/lib/i18n/client"

/** So many at a time. A long list of what was not done is no help with any of it. */
const AT_ONCE = 5
const BUTTON = "px-2.5 py-1 text-xs text-gray-700 border border-gray-300 rounded-full hover:bg-gray-100"

/** What was put off for too long: give it a day, break it up, or let it go. */
export default function DecideCard({ tasks: fromServer, today }: { tasks: Undecided[]; today: string }) {
  const t = useT()
  const router = useRouter()
  const { tasks, change } = useTaskChanges(fromServer, sayError)
  const refresh = useCallback(() => router.refresh(), [router])
  useTaskUpdates(refresh, [refresh])
  if (tasks.length === 0) return null

  const move = (task: Task, to: string | null) => {
    const moves = [{ task, to }]
    showNote({
      text: to ? t("“{title}” is for {day}", { title: task.title, day: t.day(to) }) : t("“{title}” has no date now", { title: task.title }),
      undo: () => change({ [task.id]: task }, moving(undone(moves))[1]),
    })
    change({ [task.id]: null }, moving(moves)[1])
  }

  const letGo = (task: Task) => {
    showNote({
      text: t("Let go of “{title}”", { title: task.title }),
      undo: () => change({ [task.id]: task }, updateTask(task.id, { status: task.status })),
    })
    change({ [task.id]: null }, updateTask(task.id, { status: "wont-do" }))
  }

  return (
    <section id="decide" aria-labelledby="decide-title" className="bg-white rounded-lg shadow-sm p-6 scroll-mt-20">
      <h2 id="decide-title" className="text-lg font-semibold text-gray-900">
        {t("Needs a decision")} <span className="font-normal text-gray-600">{tasks.length}</span>
      </h2>
      <p className="mt-1 text-sm text-gray-600">{t("Another day has not helped these. Give each a day that you mean, make it smaller, or let it go.")}</p>
      <ul className="mt-3 divide-y divide-gray-100">
        {(tasks as (Task & Undecided)[]).slice(0, AT_ONCE).map((task) => (
          <li key={task.id} className="py-3">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => openTask(task.id)}
                  className="max-w-full text-left font-medium text-gray-900 break-words hover:underline"
                >
                  {task.title}
                </button>
                <p className="text-sm text-gray-600">{task.why}</p>
              </div>
              <MoveMenu
                title={task.title}
                day={task.dueDate ? localDayKey(new Date(task.dueDate)) : null}
                today={today}
                repeats={false}
                onMove={(to) => move(task, to)}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => move(task, today)} aria-label={t("Do {title} today", { title: task.title })} className={BUTTON}>
                {t("Do it today")}
              </button>
              <button type="button" onClick={() => openTask(task.id)} aria-label={t("Break up {title}", { title: task.title })} className={BUTTON}>
                {t("Break it up")}
              </button>
              <button type="button" onClick={() => letGo(task)} aria-label={t("Let go of {title}", { title: task.title })} className={BUTTON}>
                {t("Let it go")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {tasks.length > AT_ONCE && <p className="mt-2 text-sm text-gray-600">{t("{n} more after these.", { n: tasks.length - AT_ONCE })}</p>}
    </section>
  )
}
