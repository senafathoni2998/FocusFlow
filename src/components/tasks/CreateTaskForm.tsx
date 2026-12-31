"use client"

import { useState, useRef } from "react"
import { createTask } from "@/app/actions/tasks"
import type { ListSummary } from "@/types/task"
import type { GoalOption } from "@/types/goal"
import type { Repeat } from "@/lib/recurrence"
import RepeatFields from "./RepeatFields"
import { answered } from "@/lib/answered"
import { POSSIBLE } from "@/lib/dateInput"
import { useStillHere } from "@/hooks/useStillHere"
import FormError from "@/components/ui/FormError"
import { useUnsaved } from "@/components/ui/Modal"
import TaskReminderFields, { withDraft } from "./TaskReminderFields"
import { useT } from "@/lib/i18n/client"

// Helper function to insert markdown around selected text
const insertMarkdown = (
  textarea: HTMLTextAreaElement,
  setValue: (value: string) => void,
  currentValue: string,
  before: string,
  after: string
) => {
  const start = textarea.selectionStart
  const end = textarea.selectionEnd
  const selectedText = currentValue.substring(start, end)

  const newText =
    currentValue.substring(0, start) +
    before +
    selectedText +
    after +
    currentValue.substring(end)

  setValue(newText)

  // Set cursor position after the inserted markdown
  setTimeout(() => {
    textarea.focus()
    textarea.setSelectionRange(
      start + before.length,
      end + before.length
    )
  }, 0)
}

interface CreateTaskFormProps {
  onClose?: () => void
  lists?: ListSummary[]
  goals?: GoalOption[]
  defaultListId?: string
}

export default function CreateTaskForm({ onClose, lists = [], goals = [], defaultListId = "" }: CreateTaskFormProps) {
  const t = useT()
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [priority, setPriority] = useState("medium")
  const [dueDate, setDueDate] = useState("")
  const [listId, setListId] = useState(defaultListId)
  const [goalId, setGoalId] = useState("")
  const [tags, setTags] = useState("")
  const [repeat, setRepeat] = useState<Repeat | null>(null)
  const [reminders, setReminders] = useState<string[]>([])
  const [reminderDraft, setReminderDraft] = useState("")
  const [timeEstimateMin, setTimeEstimateMin] = useState("")
  const [estimatedPomos, setEstimatedPomos] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const descriptionRef = useRef<HTMLTextAreaElement>(null)
  const stillHere = useStillHere()
  useUnsaved({
    title, description, priority, dueDate, listId, goalId, tags, repeat, reminders, reminderDraft,
    timeEstimateMin, estimatedPomos,
  })

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const textarea = e.currentTarget
    const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0
    const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey

    if (cmdOrCtrl) {
      if (e.key === "b") {
        e.preventDefault()
        insertMarkdown(textarea, setDescription, description, "**", "**")
      } else if (e.key === "i") {
        e.preventDefault()
        insertMarkdown(textarea, setDescription, description, "*", "*")
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)

    const result = await answered(createTask({
      title,
      description,
      priority,
      dueDate,
      listId: listId || undefined,
      goalId: goalId || undefined,
      tags: tags.split(",").map((name) => name.trim()).filter(Boolean),
      reminders: withDraft(reminders, reminderDraft),
      recurrence: repeat,
      timeEstimateMin: timeEstimateMin ? parseInt(timeEstimateMin, 10) : undefined,
      estimatedPomos: estimatedPomos ? parseInt(estimatedPomos, 10) : undefined,
    }))

    if (result.error) {
      setError(result.error)
      setLoading(false)
    } else {
      setTitle("")
      setDescription("")
      setPriority("medium")
      setDueDate("")
      setListId(defaultListId)
      setGoalId("")
      setTags("")
      setRepeat(null)
      setReminders([])
      setReminderDraft("")
      setTimeEstimateMin("")
      setEstimatedPomos("")
      setLoading(false)
      if (stillHere.current) onClose?.()
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormError message={error} />

      <div>
        <label htmlFor="title" className="block text-sm font-medium text-gray-700 mb-2">
          {t("Title *")}
        </label>
        <input
          id="title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700 placeholder:text-gray-400"
          placeholder={t("Task title")}
        />
      </div>

      <div>
        <label htmlFor="description" className="block text-sm font-medium text-gray-700 mb-2">
          {t("Description")} <span className="text-gray-400 font-normal">{t("(supports Markdown - Ctrl+B bold, Ctrl+I italic)")}</span>
        </label>
        <textarea
          ref={descriptionRef}
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={5}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition resize-none text-gray-700 placeholder:text-gray-400 font-mono text-sm"
          placeholder={t("- Add bullet points\n- **Bold** and *italic* text\n- # Headers\n- Links: [text](url)")}
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="priority" className="block text-sm font-medium text-gray-700 mb-2">
            {t("Priority")}
          </label>
          <select
            id="priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700"
          >
            <option value="high">{t("High")}</option>
            <option value="medium">{t("Medium")}</option>
            <option value="low">{t("Low")}</option>
            <option value="none">{t("None")}</option>
          </select>
        </div>

        <div>
          <label htmlFor="dueDate" className="block text-sm font-medium text-gray-700 mb-2">
            {t("Due Date")}
          </label>
          <input
            id="dueDate"
            type="date"
            {...POSSIBLE}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label htmlFor="timeEstimateMin" className="block text-sm font-medium text-gray-700 mb-2">
            {t("Time estimate")} <span className="text-gray-400 font-normal">{t("(min)")}</span>
          </label>
          <input
            id="timeEstimateMin"
            type="number"
            min="1"
            value={timeEstimateMin}
            onChange={(e) => setTimeEstimateMin(e.target.value)}
            placeholder={t("e.g. 60")}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700 placeholder:text-gray-400"
          />
        </div>

        <div>
          <label htmlFor="estimatedPomos" className="block text-sm font-medium text-gray-700 mb-2">
            {t("Est. pomodoros")}
          </label>
          <input
            id="estimatedPomos"
            type="number"
            min="1"
            value={estimatedPomos}
            onChange={(e) => setEstimatedPomos(e.target.value)}
            placeholder={t("e.g. 3")}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700 placeholder:text-gray-400"
          />
        </div>
      </div>

      <div>
        <label htmlFor="list" className="block text-sm font-medium text-gray-700 mb-2">
          {t("List")}
        </label>
        <select
          id="list"
          value={listId}
          onChange={(e) => setListId(e.target.value)}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700"
        >
          <option value="">{t("Inbox")}</option>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>

      {goals.length > 0 && (
        <div>
          <label htmlFor="goal" className="block text-sm font-medium text-gray-700 mb-2">
            {t("Goal")}
          </label>
          <select
            id="goal"
            value={goalId}
            onChange={(e) => setGoalId(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700"
          >
            <option value="">{t("No goal")}</option>
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.icon} {g.title}
              </option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label htmlFor="tags" className="block text-sm font-medium text-gray-700 mb-2">
          {t("Tags")} <span className="text-gray-400 font-normal">{t("(comma-separated)")}</span>
        </label>
        <input
          id="tags"
          type="text"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder={t("work, urgent")}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700 placeholder:text-gray-400"
        />
      </div>

      <div>
        <label htmlFor="recurrence" className="block text-sm font-medium text-gray-700 mb-2">
          {t("Repeat")}
        </label>
        <RepeatFields
          id="recurrence"
          value={repeat}
          day={dueDate}
          onChange={(next, day) => {
            setRepeat(next)
            setDueDate(day)
          }}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700"
        />
      </div>

      <TaskReminderFields
        reminders={reminders}
        onChange={setReminders}
        draft={reminderDraft}
        onDraftChange={setReminderDraft}
      />

      <div className="flex gap-3 pt-4">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition"
        >
          {t("Cancel")}
        </button>
        <button
          type="submit"
          disabled={loading}
          className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 disabled:cursor-not-allowed transition"
        >
          {t(loading ? "Creating..." : "Create Task")}
        </button>
      </div>
    </form>
  )
}
