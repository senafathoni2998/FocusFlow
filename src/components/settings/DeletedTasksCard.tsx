"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { restoreTask } from "@/app/actions/tasks"
import Card from "@/components/ui/Card"
import { answered } from "@/lib/answered"
import { useT } from "@/lib/i18n/client"

interface Deleted {
  id: string
  title: string
  steps: number
  /** yyyy-MM-dd */
  day: string
}

/** What was deleted in the last 30 days, for whoever missed the Undo. */
export default function DeletedTasksCard({ tasks: fromServer }: { tasks: Deleted[] }) {
  const router = useRouter()
  const t = useT()
  const [back, setBack] = useState<string[]>([])
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const tasks = fromServer.filter((task) => !back.includes(task.id))

  const restore = async (id: string) => {
    setBusy(id)
    setError("")
    const res = await answered(restoreTask(id))
    setBusy("")
    if (res.error) return setError(res.error)
    setBack([...back, id])
    router.refresh()
  }

  return (
    <Card className="mt-6 p-6">
      <h2 className="text-lg font-semibold text-gray-900">{t("Deleted tasks")}</h2>
      <p className="mt-1 text-sm text-gray-600">
        {tasks.length > 0
          ? t("For 30 days they can be brought back, with their steps, tags and reminders.")
          : t("Nothing was deleted in the last 30 days.")}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger-700">
          {t.said(error)}
        </p>
      )}
      {tasks.length > 0 && (
        <ul className="mt-3 max-h-80 overflow-y-auto divide-y divide-gray-100">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-3 py-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-900 break-words">{task.title}</p>
                <p className="text-xs text-gray-600">
                  {task.steps > 0
                    ? t.count(task.steps, "{day}, with 1 step", "{day}, with {n} steps", { day: t.day(task.day) })
                    : t.day(task.day)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => restore(task.id)}
                disabled={busy !== ""}
                aria-label={t("Bring back {title}", { title: task.title })}
                className="shrink-0 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                {t("Bring back")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
