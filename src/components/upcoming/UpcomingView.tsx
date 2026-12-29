"use client"

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { DndContext, MouseSensor, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core"
import QuickAddBar from "@/components/tasks/QuickAddBar"
import { useTaskChanges } from "@/hooks/useTaskChanges"
import { useTaskUpdates } from "@/hooks/useTaskUpdates"
import { useToday } from "@/hooks/useToday"
import { localDayKey } from "@/lib/habitStats"
import { moving, undone, type Move } from "@/lib/moves"
import { sayError, showNote } from "@/lib/note"
import { once } from "@/lib/once"
import { arrange, planWeek, timeLeft, weekFrom, type PlannedDay, type WeekTask } from "@/lib/week"
import type { ListSummary } from "@/types/task"
import DayHoursForm from "./DayHoursForm"
import PlannedTask, { ComesAgain } from "./PlannedTask"
import { useT } from "@/lib/i18n/client"
import { dragWords } from "@/lib/dragWords"

/** Weeks ahead that the server knows the repeating tasks of. */
const WEEKS = 4
const NONE = "waiting"

interface UpcomingViewProps {
  /** The day it is, as the server knows it. */
  day: string
  tasks: WeekTask[]
  lists: ListSummary[]
  /** Minutes for tasks on each day of the week, Sunday first, and what is left of today's. */
  dayMinutes: number[]
  leftToday: number
}

/**
 * The next seven days as time: what is planned, what there is room for, and what has
 * no day yet. A task is dragged to another day, or put there from its menu.
 */
export default function UpcomingView({ day: serverDay, tasks: fromServer, lists, dayMinutes, leftToday }: UpcomingViewProps) {
  const router = useRouter()
  const t = useT()
  const today = useToday() ?? serverDay
  const [weeksOn, setWeeksOn] = useState(0)
  const [hours, setHours] = useState(dayMinutes)
  const [showHours, setShowHours] = useState(false)
  /** What `arrange` has just moved, and where from. */
  const [moved, setMoved] = useState<Record<string, string>>({})

  const refresh = useCallback(() => router.refresh(), [router])
  const { tasks, change } = useTaskChanges(fromServer, sayError)
  useTaskUpdates(refresh, [refresh])
  useEffect(() => {
    if (today !== serverDay) refresh()
  }, [today, serverDay, refresh])

  const week = useMemo(
    () => planWeek({ from: weekFrom(today, weeksOn), today, tasks: tasks as WeekTask[], dayMinutes: hours, leftToday }),
    [today, weeksOn, tasks, hours, leftToday],
  )

  const move = (moves: Move[], text: string) => {
    showNote({
      text,
      undo: () => {
        setMoved({})
        return change(...moving(undone(moves)))
      },
    })
    change(...moving(moves))
  }

  const moveOne = (task: WeekTask, to: string | null) => {
    const from = undone([{ task, to }])[0].to
    if (to === from) return
    if (!to && task.recurrence) return sayError(t("A repeating task needs a date."))
    setMoved({})
    move([{ task, to }], to ? t("Moved “{title}” to {day}", { title: task.title, day: t.day(to) }) : t("“{title}” has no date now", { title: task.title }))
  }

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const task = tasks.find((other) => other.id === active.id)
    if (task && over) moveOne(task as WeekTask, over.id === NONE ? null : String(over.id))
  }

  const arrangeAll = () => {
    const moves = arrange(week)
    if (moves.length > 0) {
      setMoved(
        Object.fromEntries(
          undone(moves).map(({ task, to }) => [task.id, to ? t("was {day}", { day: t.day(to < today ? today : to) }) : t("had no day")]),
        ),
      )
      return move(moves, moves.length === 1 ? t("Moved “{title}”", { title: moves[0].task.title }) : t("Moved {n} tasks", { n: moves.length }))
    }
    showNote({
      text: week.days.some((d) => d.minutes > d.room)
        ? t("Nothing could be moved. What is there has to stay, or fits on no other day.")
        : week.waiting.some((task) => timeLeft(task) === null)
          ? t("Every day has room. A task without a day gets one once it says how long it takes.")
          : t("Every day has room for what is on it."),
    })
  }

  const planned = (task: WeekTask) => (
    <PlannedTask key={task.id} task={task} today={today} was={moved[task.id]} onMove={(to) => moveOne(task, to)} />
  )

  // Not by touch, where the same movement scrolls the page.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 8 } }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="mr-auto">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">{t("Upcoming")}</h1>
          <p className="text-gray-600 mt-1">{t("{from} to {to}", { from: t.date(week.days[0].day), to: t.date(week.days[6].day) })}</p>
        </div>
        <div className="flex items-center gap-1">
          <Step label={t("Earlier")} sign="‹" onClick={() => setWeeksOn(weeksOn - 1)} disabled={weeksOn === 0} />
          <Step label={t("Later|week")} sign="›" onClick={() => setWeeksOn(weeksOn + 1)} disabled={weeksOn === WEEKS - 1} />
        </div>
        <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1">
          <button
            type="button"
            onClick={() => setShowHours(!showHours)}
            aria-expanded={showHours}
            className="px-4 py-2 text-sm text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            {t("Hours a day")}
          </button>
          <button
            type="button"
            {...once(arrangeAll)} // or the second click has nothing to do, and says so in place of Undo
            className="px-4 py-2 text-sm font-medium text-white bg-primary-600 rounded-lg hover:bg-primary-700 transition"
          >
            {t("Arrange")}
          </button>
        </div>
      </div>

      {showHours && (
        <section aria-label={t("Hours a day")} className="bg-white border border-gray-200 rounded-lg p-4">
          <p className="text-sm text-gray-600 mb-3">{t("How long you can work on tasks, not how long the day is.")}</p>
          <DayHoursForm dayMinutes={hours} onChange={setHours} />
        </section>
      )}

      <QuickAddBar onCreated={refresh} lists={lists} />

      <DndContext accessibility={dragWords(t)} sensors={sensors} onDragEnd={onDragEnd}>
        <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))]">
          {week.days.map((d) => (
            <Place key={d.day} id={d.day} labelledBy={`day-${d.day}`} className="flex flex-col gap-2 p-2 min-h-24 sm:min-h-64">
              <DayHead {...d} isToday={d.day === today} />
              <ul className="space-y-1.5">
                {d.tasks.map(planned)}
                {d.again.map((task) => (
                  <ComesAgain key={task.id} task={task} />
                ))}
              </ul>
            </Place>
          ))}
        </div>

        <Place id={NONE} labelledBy="without-a-day" className="p-2">
          <h2 id="without-a-day" className="font-semibold text-gray-900 px-1">
            {t("Without a day")} <span className="font-normal text-gray-600">{week.waiting.length}</span>
          </h2>
          {week.waiting.length > 0 ? (
            <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{week.waiting.map(planned)}</ul>
          ) : (
            <p className="px-1 mt-1 text-sm text-gray-600">{t("Whatever you add above without a date waits here.")}</p>
          )}
        </Place>
      </DndContext>
    </div>
  )
}

function Step({ label, sign, ...button }: { label: string; sign: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      {...button}
      className="w-9 h-9 rounded-lg text-xl leading-none text-gray-700 hover:bg-gray-100 disabled:text-gray-300 disabled:hover:bg-transparent"
    >
      {sign}
    </button>
  )
}

/** Where a task can be dropped. */
function Place({ id, labelledBy, className, children }: { id: string; labelledBy: string; className: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={labelledBy}
      className={`rounded-xl transition-colors ${isOver ? "bg-primary-100" : "bg-gray-100"} ${className}`}
    >
      {children}
    </section>
  )
}

function DayHead({ day, minutes, room, isToday }: PlannedDay & { isToday: boolean }) {
  const t = useT()
  const over = minutes - room
  const [name, date] = t.day(day).split(", ")
  return (
    <div className="px-1">
      <h2 id={`day-${day}`} className="flex sm:block items-baseline gap-2">
        <span className={`text-sm ${isToday ? "font-semibold text-primary-700" : "text-gray-600"}`}>
          {isToday ? t("Today") : name}
        </span>{" "}
        <span className="sm:block text-lg font-semibold text-gray-900">{date}</span>
      </h2>
      <p className={`text-xs ${over > 0 ? "font-semibold text-danger-700" : "text-gray-600"}`}>
        {over > 0
          ? t("{time} too much", { time: t.minutes(over) })
          : room === 0
            ? isToday ? t("The day is over") : t("Day off")
            : minutes === 0
              ? t(isToday ? "{time} left" : "{time} free", { time: t.minutes(room) })
              : t(isToday ? "{time} of {room} left" : "{time} of {room}", { time: t.minutes(minutes), room: t.minutes(room) })}
      </p>
      <div aria-hidden="true" className="mt-1.5 h-1.5 rounded-full bg-gray-300 overflow-hidden">
        <div
          className={`h-full rounded-full ${over > 0 ? "bg-danger-600" : "bg-primary-600"}`}
          style={{ width: `${room ? Math.min(100, (minutes / room) * 100) : minutes ? 100 : 0}%` }}
        />
      </div>
    </div>
  )
}
