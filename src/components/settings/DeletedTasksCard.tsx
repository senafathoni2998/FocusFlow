"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { restoreTask } from "@/app/actions/tasks"
import Card from "@/components/ui/Card"
import { answered } from "@/lib/answered"
import { shortDay } from "@/lib/today"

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
  const [back, setBack] = useState<string[]>([])
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const tasks = fromServer.filter((t) => !back.includes(t.id))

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
      <h2 className="text-lg font-semibold text-gray-900">Deleted tasks</h2>
      <p className="mt-1 text-sm text-gray-600">
        {tasks.length > 0
          ? "For 30 days they can be brought back, with their steps, tags and reminders."
          : "Nothing was deleted in the last 30 days."}
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger-700">
          {error}
        </p>
      )}
      {tasks.length > 0 && (
        <ul className="mt-3 max-h-80 overflow-y-auto divide-y divide-gray-100">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-center gap-3 py-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-900 break-words">{task.title}</p>
                <p className="text-xs text-gray-600">
                  {shortDay(task.day)}
                  {task.steps > 0 && `, with ${task.steps} step${task.steps === 1 ? "" : "s"}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => restore(task.id)}
                disabled={busy !== ""}
                aria-label={`Bring back ${task.title}`}
                className="shrink-0 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Bring back
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
