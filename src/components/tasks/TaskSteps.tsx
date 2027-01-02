"use client"

import { useEffect, useRef, useState, type RefObject } from "react"
import { createTask, deleteTask, updateTask } from "@/app/actions/tasks"
import { answered } from "@/lib/answered"
import { useDemo } from "@/lib/demo/client"
import { sayError } from "@/lib/note"
import { dispatchTaskUpdate } from "@/lib/taskEvents"
import type { Task } from "@/types/task"
import { clientT, useT } from "@/lib/i18n/client"

interface TaskStepsProps {
  task: Task
  steps: Task[]
  /** The one that was looked for. */
  asked?: string
  onChanged: () => void
  typed: RefObject<TypedStep>
}

/** The step that is in the box, or those that the AI came up with: not on the list yet. */
export interface TypedStep {
  /** Adds it. Says what went wrong with those on their way. */
  add: () => Promise<string>
  isThere: () => boolean
  drop: () => void
}

/** The steps of a task: tick off, delete, add, or have the AI suggest some. */
export default function TaskSteps({ task, steps, asked, onChanged, typed: outside }: TaskStepsProps) {
  const t = useT()
  const demo = useDemo()
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // AI suggestions: a checklist the user approves before anything is created.
  const [suggestions, setSuggestions] = useState<{ title: string; checked: boolean }[]>([])
  const [suggesting, setSuggesting] = useState(false)
  const [addingAll, setAddingAll] = useState(false)

  /** See a change to the steps through, and say what went wrong, here or [before]. */
  const change = async (sent: Promise<{ error?: string }>, toAdd?: string, before = "") => {
    setBusy(true)
    const res = await answered(sent)
    setBusy(false)
    // By name: the next one may have been typed over it already.
    const refused = res.error && toAdd ? t('"{title}" was not added. {error}', { title: toAdd, error: t.said(res.error) }) : res.error
    const wrong = [before, refused].filter(Boolean).join(" ")
    setError(wrong)
    if (!("unreachable" in res)) onChanged()
    return { done: !res.error, wrong }
  }

  /** The last step on its way, if one is, and what went wrong up to there. */
  const adding = useRef<{ title: string; wrong: Promise<string> } | null>(null)

  const add = async () => {
    const title = typed.trim()
    // Enter, and then closing: it is on its way already.
    if (title && adding.current?.title !== title) {
      const send = async (before?: Promise<string>) => {
        const already = before ? await before : ""
        const { done, wrong } = await change(
          createTask({ title, parentTaskId: task.id, listId: task.listId ?? undefined }),
          title,
          already,
        )
        if (done) setTyped((now) => (now.trim() === title ? "" : now))
        return wrong
      }
      const mine = { title, wrong: send(adding.current?.wrong) }
      adding.current = mine
      void mine.wrong.then(() => {
        if (adding.current === mine) adding.current = null
      })
    }
    return adding.current?.wrong ?? ""
  }
  // Left with something typed, by Back for one: that is saved like the rest of the form.
  const left = useRef("")
  left.current = adding.current?.title === typed.trim() ? "" : typed.trim()
  const listId = useRef(task.listId)
  listId.current = task.listId
  useEffect(() => {
    outside.current = {
      add,
      isThere: () => !!left.current || suggesting || suggestions.length > 0,
      drop: () => (left.current = ""),
    }
  })
  useEffect(
    () => () => {
      const title = left.current
      if (!title) return
      void answered(createTask({ title, parentTaskId: task.id, listId: listId.current ?? undefined })).then(({ error }) => {
        if (error) sayError(clientT()('"{title}" was not added. {error}', { title, error: clientT().said(error) }))
        else dispatchTaskUpdate("task-updated")
      })
    },
    [task.id],
  )

  const suggest = async () => {
    if (suggesting || addingAll) return
    setSuggesting(true)
    setError("")
    try {
      const res = await fetch("/api/ai/subtasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: task.id }),
      })
      const data = await res.json()
      if (!res.ok || data.error) {
        setError(data.message || data.error || "Couldn't suggest steps.")
        return
      }
      const list: string[] = Array.isArray(data.subtasks) ? data.subtasks : []
      if (list.length === 0) setError("The AI didn't come up with any steps. Try adding more detail to the task.")
      setSuggestions(list.map((title) => ({ title, checked: true })))
    } catch {
      setError("Couldn't reach the AI. Please try again.")
    } finally {
      setSuggesting(false)
    }
  }

  const addSuggestions = async () => {
    const chosen = suggestions.filter((s) => s.checked)
    if (chosen.length === 0 || addingAll || suggesting) return
    setAddingAll(true)
    setError("")

    // One after the other, so that each gets a place of its own in the order.
    const created = new Set<string>()
    let failure = ""
    for (const s of chosen) {
      const res = await answered<{ error?: string }>(
        createTask({ title: s.title, parentTaskId: task.id, listId: task.listId ?? undefined }),
      )
      if (res.error) {
        failure = res.error
        break
      }
      created.add(s.title)
    }
    setAddingAll(false)
    if (created.size > 0) onChanged()
    // Without those that are there by now, or trying again would make them twice.
    setSuggestions((prev) => (failure ? prev.filter((s) => !created.has(s.title)) : []))
    if (failure) setError(created.size > 0 ? t("Added {n}, but couldn't add the rest: {error}", { n: created.size, error: t.said(failure) }) : failure)
  }

  const done = steps.filter((s) => s.status === "completed").length

  return (
    <section aria-labelledby="task-steps">
      <h3 id="task-steps" className="text-sm font-medium text-gray-700">
        {t("Steps")}{" "}
        {steps.length > 0 && (
          <span className="font-normal text-gray-600">
            {done}/{steps.length}
          </span>
        )}
      </h3>
      <ul>
        {steps.map((step) => (
          <li
            key={step.id}
            aria-current={step.id === asked || undefined}
            className="flex items-center gap-2 rounded aria-[current]:bg-primary-50 aria-[current]:px-2"
          >
            <label className="flex-1 min-w-0 flex items-center gap-3 py-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={step.status === "completed"}
                onChange={() =>
                  change(updateTask(step.id, { status: step.status === "completed" ? "todo" : "completed" }))
                }
                className="w-4 h-4 shrink-0 rounded border-gray-400 text-primary-600 focus:ring-primary-500"
              />
              <span
                className={`min-w-0 break-words text-sm ${step.status === "completed" ? "line-through text-gray-500" : "text-gray-800"}`}
              >
                {step.title}
              </span>
            </label>
            <button
              type="button"
              onClick={() => change(deleteTask(step.id))}
              aria-label={t("Delete step {title}", { title: step.title })}
              className="min-w-6 px-2 py-1.5 text-gray-500 hover:text-danger-600 text-xs"
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2 mt-1">
        <input
          type="text"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add()
          }}
          placeholder={t("Add a step")}
          aria-label={t("Add a step")}
          className="flex-1 min-w-0 px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none text-gray-800 placeholder:text-gray-500"
        />
        <button
          type="button"
          onClick={() => void add()}
          disabled={busy || !typed.trim()}
          className="px-3 py-1.5 text-sm text-primary-700 rounded-lg hover:bg-primary-50 disabled:opacity-50"
        >
          {t("Add")}
        </button>
        <button
          type="button"
          onClick={suggest}
          hidden={demo}
          disabled={suggesting || addingAll}
          aria-busy={suggesting}
          className="px-3 py-1.5 text-sm text-primary-700 rounded-lg hover:bg-primary-50 disabled:opacity-50 whitespace-nowrap"
        >
          {suggesting ? t("Thinking…") : `✨ ${t("Suggest")}`}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-700">
          {t.said(error)}
        </p>
      )}

      {suggestions.length > 0 && (
        <div className="mt-3 rounded-lg bg-primary-50 p-3">
          <ul className="space-y-1">
            {suggestions.map((s, i) => (
              <li key={i}>
                <label className="flex items-center gap-3 text-sm text-gray-800">
                  <input
                    type="checkbox"
                    checked={s.checked}
                    onChange={() =>
                      setSuggestions((prev) => prev.map((p, j) => (j === i ? { ...p, checked: !p.checked } : p)))
                    }
                    className="w-4 h-4 rounded border-gray-400 text-primary-600 focus:ring-primary-500"
                  />
                  {s.title}
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={addSuggestions}
              disabled={addingAll || suggesting || suggestions.every((s) => !s.checked)}
              className="px-3 py-1.5 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50"
            >
              {addingAll ? t("Adding…") : t("Add {n} selected", { n: suggestions.filter((s) => s.checked).length })}
            </button>
            <button
              type="button"
              onClick={() => {
                setSuggestions([])
                setError("")
              }}
              disabled={addingAll}
              className="px-3 py-1.5 text-sm text-gray-700 rounded-lg hover:bg-white disabled:opacity-50"
            >
              {t("Dismiss")}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
