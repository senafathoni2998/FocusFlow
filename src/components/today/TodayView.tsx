"use client"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { completeTask, undoCompleteTask, updateTask } from "@/app/actions/tasks"
import QuickAddBar from "@/components/tasks/QuickAddBar"
import FocusGoal from "@/components/timer/FocusGoal"
import { useTaskChanges } from "@/hooks/useTaskChanges"
import { useTaskUpdates } from "@/hooks/useTaskUpdates"
import { useToday } from "@/hooks/useToday"
import { localDayKey } from "@/lib/habitStats"
import { moving, undone } from "@/lib/moves"
import { sayError, showNote } from "@/lib/note"
import { once } from "@/lib/once"
import { groupSubtasksByParent } from "@/lib/subtasks"
import { planFor } from "@/lib/today"
import type { Habit } from "@/types/habit"
import type { ListSummary, Task } from "@/types/task"
import TodayHabits from "./TodayHabits"
import TodayTask, { finishId } from "./TodayTask"
import { useT } from "@/lib/i18n/client"

interface TodayViewProps {
  /** The day it is, as the server knows it. */
  day: string
  tasks: Task[]
  lists: ListSummary[]
  habits: Habit[]
  /** Minutes of focus: so far today, and enough for a day. */
  focus: { done: number; goal: number | null }
  /** How many tasks have been put off for too long. */
  toDecide: number
}

const dayOf = (task: Task) => localDayKey(new Date(task.dueDate!))

/**
 * What there is to do today, and nothing else: no filters, no columns. A task is
 * finished or moved from its line, and every such step can be taken back.
 */
export default function TodayView({ day: serverDay, tasks: fromServer, lists, habits, focus, toDecide }: TodayViewProps) {
  const router = useRouter()
  const t = useT()
  const today = useToday() ?? serverDay
  const [showDone, setShowDone] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  /** Counts what the user does, for an answer that comes when that is no longer the last thing. */
  const turn = useRef(0)

  const refresh = useCallback(() => router.refresh(), [router])
  const { tasks, change } = useTaskChanges(fromServer, sayError)
  useTaskUpdates(refresh, [refresh])

  // Left open, the page has tomorrow's tasks, but not those of the day after.
  useEffect(() => {
    if (today !== serverDay) refresh()
  }, [today, serverDay, refresh])

  const plan = useMemo(() => planFor(today, tasks), [today, tasks])
  const steps = useMemo(() => groupSubtasksByParent(tasks), [tasks])
  const listNames = useMemo(() => new Map(lists.map((l) => [l.id, l.name])), [lists])

  /** Go on with the task after this one: its line is about to take the focus along. */
  const goOnFrom = (task: Task) => {
    const open = [...plan.overdue, ...plan.today]
    const at = open.indexOf(task)
    const next = open[at + 1] ?? open[at - 1]
    ;(next ? document.getElementById(finishId(next.id)) : heading.current)?.focus()
  }

  /** Say what was done, with a way back. */
  const say = (text: string, undo: () => unknown) => {
    turn.current++
    showNote({ text, undo })
  }

  const finish = async (task: Task) => {
    goOnFrom(task)
    const asked = completeTask(task.id, dayOf(task))
    const sayFinished = () => say(t("Finished “{title}”", { title: task.title }), () => reopen(task, task.status))
    if (!task.recurrence) {
      sayFinished()
      change({ [task.id]: { status: "completed", completedAt: new Date() } }, asked)
      return
    }

    // Gone until the server has put it on its next day, and says which that is.
    const mine = ++turn.current
    const res = await change({ [task.id]: null }, asked)
    if (!("success" in res) || turn.current !== mine) return
    const { before, next } = res
    if (!before) return sayFinished() // that was the last one
    say(t("Finished “{title}”. Next: {day}", { title: task.title, day: t.day(next!) }), () =>
      change({ [task.id]: task }, undoCompleteTask(task.id, before)),
    )
  }

  const reopen = (task: Task, status: string) =>
    change({ [task.id]: { ...task, status, completedAt: null } }, updateTask(task.id, { status }))

  const move = (moved: Task[], to: string | null, text: string) => {
    const moves = moved.map((task) => ({ task, to }))
    say(text, () => change(...moving(undone(moves))))
    change(...moving(moves))
  }

  const moveOne = (task: Task, to: string | null) => {
    if (to === dayOf(task)) return
    goOnFrom(task)
    move([task], to, to ? t("Moved “{title}” to {day}", { title: task.title, day: t.day(to) }) : t("“{title}” has no date now", { title: task.title }))
  }

  const lines = (tasksOfSection: Task[]) => (
    <ul className="bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
      {tasksOfSection.map((task) => (
        <TodayTask
          key={task.id}
          task={task}
          steps={steps[task.id]}
          list={task.listId ? listNames.get(task.listId) : undefined}
          today={today}
          onFinish={() => finish(task)}
          onMove={(to) => moveOne(task, to)}
        />
      ))}
    </ul>
  )

  const open = plan.overdue.length + plan.today.length
  // A sentence with a link in it is translated whole, and cut where the link goes.
  const addOr = t("Add something above, or look at the {link}.").split("{link}")
  const putOff = t("{link}: put off for too long.").split("{link}")

  return (
    <div className="space-y-6">
      <div>
        <h1 ref={heading} tabIndex={-1} className="text-2xl sm:text-3xl font-bold text-gray-900 outline-none">
          {t.longDay(today)}
        </h1>
        <p className="text-gray-600 mt-1">
          {open === 0
            ? plan.done.length > 0
              ? t("All done for today.")
              : t("Nothing is due today.")
            : plan.minutes
              ? t.count(open, "1 task, {time} planned", "{n} tasks, {time} planned", { time: t.minutes(plan.minutes) })
              : t.count(open, "1 task", "{n} tasks|due")}
        </p>
        <div className="mt-2">
          <FocusGoal {...focus} />
        </div>
      </div>

      <QuickAddBar onCreated={refresh} lists={lists} defaultDate={today} />

      {plan.overdue.length > 0 && (
        <section aria-labelledby="today-overdue">
          <div className="flex items-baseline justify-between gap-4 mb-2">
            <h2 id="today-overdue" className="font-semibold text-danger-700">
              {t("Overdue")} <span className="font-normal">{plan.overdue.length}</span>
            </h2>
            <button
              type="button"
              onClick={() => {
                const n = plan.overdue.length
                heading.current?.focus() // this button goes with the section
                move(plan.overdue, today, n === 1 ? t("Moved “{title}” to today", { title: plan.overdue[0].title }) : t("Moved {n} tasks to today", { n }))
              }}
              className="text-sm text-primary-700 hover:text-primary-900"
            >
              {t(plan.overdue.length > 1 ? "Move all to today" : "Move to today")}
            </button>
          </div>
          {lines(plan.overdue)}
        </section>
      )}

      {plan.today.length > 0 && (
        <section aria-labelledby="today-today">
          <h2 id="today-today" className="font-semibold text-gray-900 mb-2">
            {t("Today")} <span className="font-normal text-gray-600">{plan.today.length}</span>
          </h2>
          {lines(plan.today)}
        </section>
      )}

      {open === 0 && (
        <p className="text-gray-600">
          {addOr[0]}
          <Link href="/tasks?horizon=next7days" className="text-primary-700 hover:text-primary-900 underline">
            {t("next 7 days")}
          </Link>
          {addOr[1]}
        </p>
      )}

      <TodayHabits habits={habits} today={today} say={sayError} />

      {toDecide > 0 && (
        <p className="text-sm text-gray-600">
          {putOff[0]}
          <Link href="/dashboard#decide" className="text-primary-700 hover:text-primary-900 underline">
            {t.count(toDecide, "1 task needs a decision", "{n} tasks need a decision")}
          </Link>
          {putOff[1]}
        </p>
      )}

      {plan.done.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowDone(!showDone)}
            aria-expanded={showDone}
            className="text-sm text-gray-600 hover:text-gray-900"
          >
            {t("{n} done today", { n: plan.done.length })}
          </button>
          {showDone && (
            <ul className="mt-2 bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
              {plan.done.map((task) => (
                <li key={task.id} className="flex items-center gap-1 pl-1 pr-3 py-1">
                  <button
                    type="button"
                    {...once(() => reopen(task, "todo"))}
                    aria-label={t("Reopen {title}", { title: task.title })}
                    className="p-2 rounded-lg shrink-0"
                  >
                    <span className="block w-6 h-6 rounded-full bg-success-600 text-white text-xs leading-6">✓</span>
                  </button>
                  <span className="min-w-0 break-words text-gray-600 line-through">{task.title}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
