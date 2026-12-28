"use client"

import { addDays, differenceInCalendarDays } from "date-fns"
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react"
import { updateTask } from "@/app/actions/tasks"
import { useAutosave } from "@/hooks/useAutosave"
import { formatMinutes } from "@/lib/duration"
import { localDayKey } from "@/lib/habitStats"
import { dayFor, repeatOf, type Repeat } from "@/lib/recurrence"
import { finishTask, removeTask } from "@/lib/taskActions"
import { dispatchTaskUpdate } from "@/lib/taskEvents"
import { otherDays } from "@/lib/today"
import Markdown from "@/components/ui/Markdown"
import SaveState from "@/components/ui/SaveState"
import type { GoalOption } from "@/types/goal"
import type { ListSummary, Task } from "@/types/task"
import TaskReminderFields, { withDraft } from "./TaskReminderFields"
import RepeatFields from "./RepeatFields"
import TaskSteps, { type TypedStep } from "./TaskSteps"

export interface LoadedTask {
  task: Task
  steps: Task[]
  lists: ListSummary[]
  goals: GoalOption[]
}

/** What the panel asks of the form in it. */
export interface OpenForm {
  /** Saves what is left. Says whether all is saved. */
  settle: () => Promise<boolean>
  /** Whether it has anything that is not saved, or only half typed. */
  isTouched: () => boolean
}

interface TaskDetailsProps extends LoadedTask {
  /** What was opened: the task, or one of its steps. */
  asked: string
  form: RefObject<OpenForm>
  onStepsChanged: () => void
  onClose: () => void
  /** The task was finished or deleted. */
  onGone: () => void
}

const FIELD =
  "w-full px-3 py-2 text-sm text-gray-800 bg-white border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none placeholder:text-gray-500"

const PRIORITIES = [
  ["none", "None"],
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
]

/** A date as an <input type="date"> takes it. */
const dayOf = (date: Date | string | null | undefined) => (date ? localDayKey(new Date(date)) : "")
/** Not while the year is typed: 2027 is 0002 first, then 0020. */
const isWhole = (day: string) => day === "" || /^(19|[2-9]\d)\d\d-/.test(day)
const names = (tags: string) => tags.split(",").map((t) => t.trim()).filter(Boolean)
const minutes = (typed: string) => (typed ? parseInt(typed, 10) : null)

/** Put `mark` around what is selected, as Ctrl+B and Ctrl+I do. */
function markdown(e: KeyboardEvent<HTMLTextAreaElement>, set: (text: string) => void) {
  const mark = { b: "**", i: "*" }[e.key]
  if (!mark || !(e.ctrlKey || e.metaKey)) return
  e.preventDefault()
  const area = e.currentTarget
  const { selectionStart: from, selectionEnd: to, value } = area
  set(value.slice(0, from) + mark + value.slice(from, to) + mark + value.slice(to))
  setTimeout(() => area.setSelectionRange(from + mark.length, to + mark.length), 0)
}

function Row({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="grid grid-cols-[6.5rem_1fr] items-center gap-3">
      <label htmlFor={id} className="text-sm text-gray-700">
        {label}
      </label>
      {children(id)}
    </div>
  )
}

/** All that there is to a task. It is saved while it is changed. */
export default function TaskDetails({
  task,
  steps,
  lists,
  goals,
  asked,
  form,
  onStepsChanged,
  onClose,
  onGone,
}: TaskDetailsProps) {
  const [title, setTitle] = useState(task.title)
  const [description, setDescription] = useState(task.description ?? "")
  const [status, setStatus] = useState(task.status)
  const [priority, setPriority] = useState(task.priority)
  const [dueDate, setDueDate] = useState(dayOf(task.dueDate))
  const [listId, setListId] = useState(task.listId ?? "")
  const [goalId, setGoalId] = useState(task.goalId ?? "")
  const [tags, setTags] = useState((task.tags ?? []).map((t) => t.name).join(", "))
  /** Without the one that is being typed, or "wo" and "wor" would become tags on the way to "work". */
  const [wholeTags, setWholeTags] = useState(tags)
  const [repeat, setRepeat] = useState(() => repeatOf(task.recurrence))
  const [startDate, setStartDate] = useState(dayOf(task.startDate))
  /** When the ones that were put off were to ring in the first place. */
  const putOffFrom = useRef(
    new Map((task.reminders ?? []).flatMap((r) => (r.snoozedFrom ? [[new Date(r.triggerAt).toISOString(), r.snoozedFrom]] : []))),
  )
  const changeDue = (day: string) => {
    setDueDate(day)
    // As when it is moved on the Today page.
    const from = wholeDay.current
    if (from && day && isWhole(day)) {
      const days = differenceInCalendarDays(new Date(`${day}T00:00`), new Date(`${from}T00:00`))
      setReminders((all) => all.map((r) => addDays(new Date(putOffFrom.current.get(r) ?? r), days).toISOString()))
    }
  }
  const [timeEstimateMin, setTimeEstimateMin] = useState(String(task.timeEstimateMin ?? ""))
  const [estimatedPomos, setEstimatedPomos] = useState(String(task.estimatedPomos ?? ""))
  const [reminders, setReminders] = useState(
    (task.reminders ?? []).map((r) => new Date(r.triggerAt).toISOString()),
  )
  const [reminderDraft, setReminderDraft] = useState("")
  const [busy, setBusy] = useState(false)

  // The last ones that make sense. What repeats has a date, and starts before it is due.
  const wholeTitle = useRef(title)
  if (title.trim()) wholeTitle.current = title.trim()
  const wholeDay = useRef(dueDate)
  if (isWhole(dueDate) && (dueDate || !repeat)) wholeDay.current = dueDate
  // Nothing starts after it is due. What was picked stays in the field: a date that is typed
  // is another one after each digit, and the start is right again after the last.
  const wholeStart = useRef(startDate)
  const startsTooLate = !!startDate && !!wholeDay.current && startDate > wholeDay.current
  if (isWhole(startDate)) wholeStart.current = startsTooLate ? wholeDay.current : startDate

  const values = {
      title: wholeTitle.current,
      description,
      status,
      priority,
      dueDate: wholeDay.current,
      startDate: wholeStart.current,
      listId: listId || null,
      goalId: goalId || null,
      tags: names(wholeTags),
      recurrence: repeat,
      timeEstimateMin: minutes(timeEstimateMin),
      estimatedPomos: minutes(estimatedPomos),
      reminders,
  }
  const saving = useAutosave(
    values,
    async (changed) => {
      const res = await updateTask(task.id, changed)
      if (!("error" in res)) dispatchTaskUpdate("task-updated", { by: "panel" })
      return res
    },
    { ...values, tags: names(tags), reminders: withDraft(reminders, reminderDraft) },
  )

  const [wish, setWish] = useState("")
  const typedStep = useRef<TypedStep>({ add: async () => "", isThere: () => false, drop: () => {} })
  useEffect(() => {
    form.current = {
      settle: async () => {
        setWholeTags(tags)
        setReminders((all) => withDraft(all, reminderDraft))
        setReminderDraft("")
        await new Promise((drawn) => setTimeout(drawn))
        const wrong = await typedStep.current.add()
        return (await saving.flush()) && !wrong
      },
      isTouched: () => typedStep.current.isThere() || !!wish || saving.isUnsaved(),
    }
  })

  /** Finish it or delete it, with all that was typed: Undo is to bring that back as well. */
  const leave = async (act: () => Promise<boolean>) => {
    setBusy(true)
    if ((await form.current.settle()) && (await act())) onGone()
    else setBusy(false)
  }

  // A repeating task goes on to its next date then, which this is not the place to see.
  const finish = () => leave(() => finishTask({ ...task, title, status, dueDate: wholeDay.current && `${wholeDay.current}T00:00` }))
  const finished = status === "completed"

  const actual = task.actualMin ?? 0
  const estimate = minutes(timeEstimateMin)

  return (
    <>
      <div className="flex items-start gap-1 px-3 pt-3">
        <button
          type="button"
          onClick={finished ? () => setStatus("todo") : finish}
          disabled={busy}
          aria-label={`${finished ? "Reopen" : "Finish"} ${task.title}`}
          className="p-2 shrink-0 group"
        >
          <span
            className={`block w-6 h-6 rounded-full border-2 text-xs leading-5 ${
              finished
                ? "border-success-500 bg-success-500 text-white"
                : "border-gray-500 text-transparent group-hover:text-gray-600 group-hover:bg-gray-100"
            }`}
          >
            ✓
          </span>
        </button>
        <textarea
          value={title}
          onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
          rows={Math.max(1, Math.ceil(title.length / 32))}
          aria-label="Title"
          aria-invalid={!title.trim()}
          className="flex-1 min-w-0 py-1.5 text-lg leading-snug font-semibold text-gray-900 bg-transparent resize-none outline-none rounded focus:bg-gray-50"
        />
        <button type="button" onClick={onClose} aria-label="Close" className="p-2 text-gray-600 hover:text-gray-900">
          ✕
        </button>
      </div>

      <SaveState
        {...saving}
        wrong={
          !title.trim()
            ? "A task needs a title."
            : repeat && !dueDate
              ? "A task that repeats needs a date."
              : startsTooLate
                ? "It can't start after it is due, so it starts on that day."
                : ""
        }
        onGiveUp={() => {
          saving.drop()
          typedStep.current.drop()
          onGone()
        }}
        className="px-5"
      />

      <div className="flex-1 overflow-y-auto px-5 pt-2 pb-6 space-y-6">
        <TaskSteps task={task} steps={steps} asked={asked} onChanged={onStepsChanged} typed={typedStep} />

        <Notes text={description} onChange={setDescription} />

        <div className="space-y-3">
          <Row label="Due">
            {(id) => (
              <input id={id} type="date" value={dueDate} onChange={(e) => changeDue(e.target.value)} className={FIELD} />
            )}
          </Row>
          <div className="flex flex-wrap gap-2 pl-[7.25rem]">
            {[...otherDays(localDayKey(new Date())), { label: "No date", day: "" }]
              .filter(({ day }) => day !== dueDate && (day || !repeat))
              .map(({ label, day }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => changeDue(day)}
                  className="px-2.5 py-1 text-xs text-gray-700 border border-gray-300 rounded-full hover:bg-gray-100"
                >
                  {label}
                </button>
              ))}
          </div>

          <Row label="Repeat">
            {(id) => (
              <RepeatFields
                id={id}
                value={repeat}
                day={isWhole(dueDate) ? dueDate : wholeDay.current}
                onChange={(next, day) => {
                  setRepeat(next)
                  changeDue(day)
                }}
                className={FIELD}
              />
            )}
          </Row>
          <Row label="Not before">
            {(id) => (
              <input
                id={id}
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={FIELD}
              />
            )}
          </Row>
          {startDate > localDayKey(new Date()) && !startsTooLate && (
            <p className="pl-[7.25rem] text-xs text-gray-600">Until then it is left out of your tasks.</p>
          )}
        </div>

        <div
          onBlur={() => {
            setReminders(withDraft(reminders, reminderDraft))
            setReminderDraft("")
          }}
        >
          <TaskReminderFields
            reminders={reminders}
            onChange={setReminders}
            draft={reminderDraft}
            onDraftChange={setReminderDraft}
          />
        </div>

        <fieldset className="grid grid-cols-[6.5rem_1fr] items-center gap-3">
          <legend className="contents">
            <span className="text-sm text-gray-700">Priority</span>
          </legend>
          <div className="flex rounded-lg border border-gray-300 overflow-hidden">
            {PRIORITIES.map(([value, label]) => (
              <label
                key={value}
                className="flex-1 text-center text-sm py-2 cursor-pointer text-gray-700 has-[:checked]:bg-primary-50 has-[:checked]:text-primary-800 has-[:checked]:font-medium has-[:focus-visible]:ring-2 ring-inset ring-primary-500"
              >
                <input
                  type="radio"
                  name="priority"
                  value={value}
                  checked={priority === value}
                  onChange={() => setPriority(value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="space-y-3">
          <Row label="Status">
            {(id) => (
              <select
                id={id}
                value={status}
                onChange={(e) => (e.target.value === "completed" ? finish() : setStatus(e.target.value))}
                disabled={busy}
                className={FIELD}
              >
                <option value="todo">To do</option>
                <option value="in-progress">In progress</option>
                <option value="completed">Completed</option>
                <option value="wont-do">Won&apos;t do</option>
              </select>
            )}
          </Row>
          <Row label="Time it takes">
            {(id) => (
              <div className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  id={id}
                  type="number"
                  min="1"
                  value={timeEstimateMin}
                  onChange={(e) => setTimeEstimateMin(e.target.value)}
                  className={`${FIELD} !w-20`}
                />
                minutes
              </div>
            )}
          </Row>
          <Row label="Pomodoros">
            {(id) => (
              <input
                id={id}
                type="number"
                min="1"
                value={estimatedPomos}
                onChange={(e) => setEstimatedPomos(e.target.value)}
                className={`${FIELD} !w-20`}
              />
            )}
          </Row>
          {actual > 0 && (
            <p className="pl-[7.25rem] text-sm text-gray-700">
              {formatMinutes(actual)} spent
              {estimate !== null &&
                (actual === estimate
                  ? ", as planned"
                  : `, ${formatMinutes(Math.abs(actual - estimate))} ${actual > estimate ? "over" : "left"}`)}
            </p>
          )}
          <Row label="List">
            {(id) => (
              <select id={id} value={listId} onChange={(e) => setListId(e.target.value)} className={FIELD}>
                <option value="">Inbox</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
          </Row>
          {(goals.length > 0 || goalId) && (
            <Row label="Goal">
              {(id) => (
                <select id={id} value={goalId} onChange={(e) => setGoalId(e.target.value)} className={FIELD}>
                  <option value="">No goal</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.icon} {g.title}
                    </option>
                  ))}
                </select>
              )}
            </Row>
          )}
          <Row label="Tags">
            {(id) => (
              <input
                id={id}
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                onBlur={() => setWholeTags(tags)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setWholeTags(tags)
                }}
                placeholder="work, urgent"
                className={FIELD}
              />
            )}
          </Row>
        </div>

        <AskAI
          taskId={task.id}
          wish={wish}
          setWish={setWish}
          tags={names(tags)}
          fields={{ title, description, priority, dueDate, listId, goalId, tags, recurrence: repeat }}
          set={(fields) => {
            if (fields.title !== undefined) setTitle(fields.title)
            if (fields.description !== undefined) setDescription(fields.description)
            if (fields.priority !== undefined) setPriority(fields.priority)
            if (fields.dueDate !== undefined) changeDue(fields.dueDate)
            if (fields.listId !== undefined) setListId(fields.listId)
            if (fields.goalId !== undefined) setGoalId(fields.goalId)
            if (fields.recurrence !== undefined) setRepeat(fields.recurrence)
            if (fields.tags !== undefined) {
              setTags(fields.tags)
              setWholeTags(fields.tags)
            }
          }}
        />

        <button
          type="button"
          onClick={() => leave(() => removeTask({ id: task.id, title }))}
          disabled={busy}
          className="text-sm text-danger-700 hover:underline disabled:opacity-50"
        >
          Delete this task
        </button>
      </div>
    </>
  )
}

/** Shown as it is meant, with links that work, until somebody goes to change it. */
function Notes({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const [writing, setWriting] = useState(false)
  const heading = <span className="text-sm font-medium text-gray-700">Notes</span>

  if (text.trim() && !writing) {
    return (
      <div>
        <div className="flex items-center justify-between">
          {heading}
          <button type="button" onClick={() => setWriting(true)} className="text-sm text-primary-700 hover:underline">
            Edit notes
          </button>
        </div>
        <div
          className="mt-1 px-3 py-2 text-sm text-gray-800 rounded-lg border border-transparent hover:border-gray-300 break-words cursor-text"
          onClick={(e) => {
            // Not at the end of a selection, nor on a link.
            if (!(e.target as Element).closest("a") && !window.getSelection()?.toString()) setWriting(true)
          }}
        >
          <Markdown text={text} />
        </div>
      </div>
    )
  }
  return (
    <label className="block">
      {heading}
      <textarea
        autoFocus={writing}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setWriting(true)}
        onBlur={() => setWriting(false)}
        onKeyDown={(e) => markdown(e, onChange)}
        rows={Math.min(14, Math.max(3, text.split("\n").length + 1))}
        placeholder="Markdown works, and Ctrl+B and Ctrl+I"
        className={`${FIELD} mt-1`}
      />
    </label>
  )
}

type Fields = Record<"title" | "description" | "priority" | "dueDate" | "listId" | "goalId" | "tags", string> & {
  recurrence: Repeat | null
}

const SAID: Record<keyof Fields, string> = {
  title: "Title",
  description: "Notes",
  priority: "Priority",
  dueDate: "Due date",
  listId: "List",
  goalId: "Goal",
  tags: "Tags",
  recurrence: "Repeat",
}

/** Say what should be different. It is, at once, and can be taken back. */
function AskAI({
  taskId,
  wish,
  setWish,
  tags,
  fields,
  set,
}: {
  taskId: string
  wish: string
  setWish: (wish: string) => void
  tags: string[]
  fields: Fields
  set: (fields: Partial<Fields>) => void
}) {
  const [thinking, setThinking] = useState(false)
  const [error, setError] = useState("")
  const [did, setDid] = useState<{ said: string; before: Partial<Fields> } | null>(null)

  const ask = async () => {
    const instruction = wish.trim()
    if (!instruction || thinking) return
    setThinking(true)
    setError("")
    setDid(null)
    try {
      const res = await fetch("/api/ai/task-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, instruction }),
      })
      const data = await res.json()
      if (!res.ok || data.error) {
        setError(data.message || data.error || "The AI couldn't do that. Try saying it another way.")
        return
      }
      const next: Partial<Fields> = {}
      for (const key of Object.keys(SAID) as (keyof Fields)[]) {
        const value = data.changes?.[key]
        if (value === undefined) continue
        if (key === "recurrence") next.recurrence = value
        else next[key] = Array.isArray(value) ? value.join(", ") : value ?? ""
      }
      if (next.recurrence) {
        const day = next.dueDate ?? fields.dueDate
        const fits = dayFor(next.recurrence, day)
        if (fits !== day) next.dueDate = fits
      }
      const keys = Object.keys(next) as (keyof Fields)[]
      if (keys.length === 0) {
        setError("The AI didn't find anything to change. Try being more specific.")
        return
      }
      // It answers with all the tags there are to be, and may have forgotten one.
      const left = next.tags === undefined ? [] : names(next.tags).map((t) => t.toLowerCase())
      const lost = next.tags === undefined ? [] : tags.filter((t) => !left.includes(t.toLowerCase()))
      setDid({
        said: keys.map((key) => (key === "tags" && lost.length ? `Tags (without ${lost.join(", ")})` : SAID[key])).join(", "),
        before: Object.fromEntries(keys.map((key) => [key, fields[key]])),
      })
      set(next)
      setWish("")
    } catch {
      setError("Couldn't reach the AI. Check your connection and try again.")
    } finally {
      setThinking(false)
    }
  }

  return (
    <div>
      <label htmlFor="task-ai" className="text-sm font-medium text-gray-700">
        ✨ Tell the AI what to change
      </label>
      <div className="flex gap-2 mt-1">
        <input
          id="task-ai"
          type="text"
          value={wish}
          onChange={(e) => setWish(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void ask()
          }}
          readOnly={thinking}
          placeholder="Push to next Friday and make it urgent"
          className={FIELD}
        />
        <button
          type="button"
          onClick={ask}
          disabled={thinking || !wish.trim()}
          className="px-3 py-2 text-sm text-primary-700 rounded-lg hover:bg-primary-50 disabled:opacity-50 whitespace-nowrap"
        >
          {thinking ? "Thinking…" : "Apply"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-700">
          {error}
        </p>
      )}
      {did && (
        <p role="status" className="mt-2 text-sm text-gray-700">
          Changed: {did.said}.{" "}
          <button
            type="button"
            onClick={() => {
              set(did.before)
              setDid(null)
            }}
            className="font-semibold text-primary-700 underline"
          >
            Undo
          </button>
        </p>
      )}
    </div>
  )
}
