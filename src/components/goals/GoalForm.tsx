"use client"

import { useState } from "react"
import { createGoal, updateGoal } from "@/app/actions/goals"
import { GOAL_COLORS } from "@/types/goal"
import type { Goal } from "@/types/goal"
import { answered } from "@/lib/answered"
import { useStillHere } from "@/hooks/useStillHere"
import FormError from "@/components/ui/FormError"
import { useUnsaved } from "@/components/ui/Modal"
import { MOST_COUNTED } from "@/lib/goalStats"
import { useT } from "@/lib/i18n/client"

const COLOR_DOT: Record<string, string> = {
  primary: "bg-primary-500",
  success: "bg-success-500",
  warning: "bg-warning-500",
  danger: "bg-danger-500",
}

/** UTC-midnight Date -> yyyy-mm-dd (targetDate is keyed by calendar day). */
function toDateInput(d?: Date | string | null): string {
  if (!d) return ""
  const dt = new Date(d)
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`
}

interface GoalFormProps {
  goal?: Goal
  onClose?: () => void
  onSaved?: () => void
}

export default function GoalForm({ goal, onClose, onSaved }: GoalFormProps) {
  const t = useT()
  const [title, setTitle] = useState(goal?.title ?? "")
  const [description, setDescription] = useState(goal?.description ?? "")
  const [icon, setIcon] = useState(goal?.icon ?? "🎯")
  const [color, setColor] = useState(goal?.color ?? "primary")
  const [progressType, setProgressType] = useState(goal?.progressType ?? "manual")
  const [currentValue, setCurrentValue] = useState(String(goal?.currentValue ?? 0))
  const [manualProgress, setManualProgress] = useState(String(goal?.manualProgress ?? 0))
  const [targetValue, setTargetValue] = useState(String(goal?.targetValue ?? 10))
  const [unit, setUnit] = useState(goal?.unit ?? "")
  const [targetDate, setTargetDate] = useState(toDateInput(goal?.targetDate))
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const stillHere = useStillHere()
  useUnsaved({ title, description, icon, color, progressType, currentValue, manualProgress, targetValue, unit, targetDate })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")

    const isNumeric = progressType === "numeric"
    let target: number | null = null
    if (isNumeric) {
      target = Number(targetValue)
      if (!Number.isFinite(target) || target <= 0) {
        setError("Enter a target greater than 0")
        return
      }
    }

    setLoading(true)
    // Send explicit null (not undefined) so clearing a field actually clears it.
    const payload = {
      title,
      description: description || null,
      icon,
      color,
      progressType,
      // Only when it was changed here. It may have gone up elsewhere in the meantime.
      ...(isNumeric && Number(currentValue) !== (goal?.currentValue ?? 0) && { currentValue: Number(currentValue) }),
      ...(progressType === "manual" &&
        Number(manualProgress) !== (goal?.manualProgress ?? 0) && { manualProgress: Number(manualProgress) }),
      targetValue: target,
      unit: isNumeric ? unit || null : null,
      targetDate: targetDate || null,
    }

    const res = await answered(goal ? updateGoal(goal.id, payload) : createGoal(payload))
    setLoading(false)

    if (res.error) {
      setError(res.error)
    } else {
      onSaved?.()
      if (stillHere.current) onClose?.()
    }
  }

  const fromTasks = t("Progress tracks the share of this goal's tasks marked complete. Assign a task to this goal from the task's {field} field.").split("{field}")

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormError message={error} />

      <div className="flex gap-3 items-end">
        <div>
          <label htmlFor="goal-icon" className="block text-sm font-medium text-gray-700 mb-2">{t("Icon")}</label>
          <input
            id="goal-icon"
            value={icon}
            onChange={(e) => setIcon(e.target.value)}
            maxLength={2}
            className="w-14 px-2 py-2 text-center border border-gray-300 rounded-lg text-lg outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>
        <div className="flex-1">
          <label htmlFor="goal-title" className="block text-sm font-medium text-gray-700 mb-2">{t("Title *")}</label>
          <input
            id="goal-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder={t("e.g. Read 12 books this year")}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700 placeholder:text-gray-400"
          />
        </div>
      </div>

      <div>
        <label htmlFor="goal-description" className="block text-sm font-medium text-gray-700 mb-2">{t("Notes")}</label>
        <textarea
          id="goal-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          placeholder={t("Why does this matter?")}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700 placeholder:text-gray-400"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">{t("Color")}</label>
        <div className="flex gap-2">
          {GOAL_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={t(`${c}|color`)}
              className={`w-8 h-8 rounded-full ${COLOR_DOT[c]} ${
                color === c ? "ring-2 ring-offset-2 ring-gray-400" : ""
              }`}
            />
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="goal-progress" className="block text-sm font-medium text-gray-700 mb-2">{t("Progress")}</label>
        <select
          id="goal-progress"
          value={progressType}
          onChange={(e) => setProgressType(e.target.value)}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
        >
          <option value="manual">{t("Track by percent")}</option>
          <option value="numeric">{t("Count toward a target")}</option>
          <option value="tasks">{t("From linked tasks")}</option>
        </select>
      </div>

      {progressType === "manual" && (
        <div>
          <label htmlFor="goal-percent" className="block text-sm font-medium text-gray-700 mb-2">{t("Percent done")}</label>
          <input
            id="goal-percent"
            type="number"
            min="0"
            max="100"
            required
            value={manualProgress}
            onChange={(e) => setManualProgress(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
          />
        </div>
      )}

      {progressType === "numeric" && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="goal-sofar" className="block text-sm font-medium text-gray-700 mb-2">{t("So far")}</label>
            <input
              id="goal-sofar"
              type="number"
              min="0"
              max={MOST_COUNTED}
              step="any"
              required
              value={currentValue}
              onChange={(e) => setCurrentValue(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
            />
          </div>
          <div>
            <label htmlFor="goal-target" className="block text-sm font-medium text-gray-700 mb-2">{t("Target")}</label>
            <input
              id="goal-target"
              type="number"
              min="0"
              max={MOST_COUNTED}
              step="any"
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="goal-unit" className="block text-sm font-medium text-gray-700 mb-2">{t("Unit")}</label>
            <input
              id="goal-unit"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder={t("books")}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700 placeholder:text-gray-400"
            />
          </div>
        </div>
      )}

      {progressType === "tasks" && (
        <p className="text-xs text-gray-500">
          {fromTasks[0]}
          <span className="font-medium">{t("Goal")}</span>
          {fromTasks[1]}
        </p>
      )}

      <div>
        <label htmlFor="goal-deadline" className="block text-sm font-medium text-gray-700 mb-2">{t("Deadline")}</label>
        <input
          id="goal-deadline"
          type="date"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary-500 text-gray-700"
        />
      </div>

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
          {t(loading ? "Saving..." : goal ? "Save" : "Create Goal")}
        </button>
      </div>
    </form>
  )
}
