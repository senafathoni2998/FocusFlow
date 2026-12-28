"use client"

import { useState, useEffect } from "react"
import { getTasks } from "@/app/actions/tasks"
import { FOCUS_DEFAULTS, type FocusSettings } from "@/lib/focusSettings"
import FocusSettingsForm from "./FocusSettingsForm"
import { formatTime, lengthOf, TIMER_LABELS, useFocusTimer, type TimerType } from "./useFocusTimer"

interface Task {
  id: string
  title: string
}

const UNSAVED = "This session is over, but not saved yet. Throw it away?"

export default function PomodoroTimer({ userId, settings: fromServer }: { userId: string; settings: FocusSettings }) {
  const { timer, secondsLeft, error, start, pause, resume, stop } = useFocusTimer(userId)
  const [tasks, setTasks] = useState<Task[]>([])
  // What Start will start. A session under way has its own type and task.
  const [chosenType, setChosenType] = useState<TimerType>("pomodoro")
  const [chosenTaskId, setChosenTaskId] = useState("")
  const [settings, setSettings] = useState(fromServer)
  const [showSettings, setShowSettings] = useState(false)

  const type = timer?.type ?? chosenType
  const length = 60 * (timer ? timer.length ?? lengthOf(type, FOCUS_DEFAULTS) : lengthOf(type, settings))
  const timeLeft = timer ? secondsLeft : length
  const progress = ((length - timeLeft) / length) * 100

  // Load tasks on mount
  useEffect(() => {
    loadTasks()
  }, [])

  const loadTasks = async () => {
    const userTasks = await getTasks()
    setTasks(userTasks.filter((t: any) => t.status !== "completed"))
  }

  const handleTypeChange = (newType: TimerType) => {
    if (timer) {
      const state = timer.endsAt ? "running" : "paused"
      if (!confirm(timer.rang ? UNSAVED : `Timer is ${state}. Switch anyway?`)) return
      stop()
    }
    setChosenType(newType)
  }

  const handleReset = () => {
    if (!timer?.rang || confirm(UNSAVED)) stop()
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-white rounded-lg shadow-lg p-8">
        <h2 className="text-2xl font-bold text-gray-900 mb-6 text-center">
          {TIMER_LABELS[type]}
        </h2>

        {/* Timer Type Selector */}
        <div className="flex justify-center gap-3 mb-8">
          <button
            onClick={() => handleTypeChange("pomodoro")}
            className={`px-4 py-2 rounded-lg transition ${
              type === "pomodoro"
                ? "bg-primary-600 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            Focus
          </button>
          <button
            onClick={() => handleTypeChange("short-break")}
            className={`px-4 py-2 rounded-lg transition ${
              type === "short-break"
                ? "bg-success-600 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            Short Break
          </button>
          <button
            onClick={() => handleTypeChange("long-break")}
            className={`px-4 py-2 rounded-lg transition ${
              type === "long-break"
                ? "bg-success-600 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            Long Break
          </button>
        </div>

        {/* Task Selector */}
        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Associated Task (Optional)
          </label>
          <select
            value={timer ? timer.task?.id ?? "" : chosenTaskId}
            onChange={(e) => setChosenTaskId(e.target.value)}
            disabled={!!timer}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <option value="">No task selected</option>
            {/* Completed since, or the list is still on its way. */}
            {timer?.task && !tasks.some((t) => t.id === timer.task?.id) && (
              <option value={timer.task.id}>{timer.task.title}</option>
            )}
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
        </div>

        {/* Timer Display */}
        <div className="relative mx-auto mb-8 flex aspect-square w-56 items-center justify-center sm:w-72">
          <div className={`${timeLeft < 100 * 60 ? "text-6xl" : "text-5xl"} font-bold text-gray-900 font-mono`}>
            {formatTime(timeLeft)}
          </div>

          {/* Progress Ring */}
          <svg viewBox="0 0 288 288" aria-hidden="true" className="absolute inset-0 h-full w-full">
            <circle
              cx="144"
              cy="144"
              r="140"
              stroke="currentColor"
              strokeWidth="8"
              fill="none"
              className="text-gray-200"
            />
            <circle
              cx="144"
              cy="144"
              r="140"
              stroke="currentColor"
              strokeWidth="8"
              fill="none"
              strokeDasharray={`${2 * Math.PI * 140}`}
              strokeDashoffset={`${2 * Math.PI * 140 * (1 - progress / 100)}`}
              className={`${
                type === "pomodoro"
                  ? "text-primary-600"
                  : "text-success-600"
              } transition-all duration-1000`}
              transform="rotate(-90 144 144)"
            />
          </svg>
        </div>

        {error && (
          <p role="alert" className="mb-4 text-center text-danger-700">
            {error}
          </p>
        )}

        {/* Controls */}
        <div className="flex justify-center gap-4">
          {!timer ? (
            <button
              onClick={() => start(type, lengthOf(type, settings), tasks.find((t) => t.id === chosenTaskId) ?? null)}
              className="px-8 py-3 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium text-lg"
            >
              Start
            </button>
          ) : (
            <>
              {timer.endsAt === null ? (
                <button
                  onClick={resume}
                  className="px-8 py-3 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium text-lg"
                >
                  Resume
                </button>
              ) : (
                !timer.rang && (
                  <button
                    onClick={pause}
                    className="px-8 py-3 bg-warning-600 text-white rounded-lg hover:bg-warning-700 transition font-medium text-lg"
                  >
                    Pause
                  </button>
                )
              )}
              <button
                onClick={handleReset}
                className="px-8 py-3 bg-danger-600 text-white rounded-lg hover:bg-danger-700 transition font-medium text-lg"
              >
                Reset
              </button>
            </>
          )}
        </div>

        <div className="mt-8 border-t border-gray-200 pt-4">
          <button
            type="button"
            onClick={() => setShowSettings(!showSettings)}
            aria-expanded={showSettings}
            className="text-sm text-primary-700 hover:text-primary-900"
          >
            Lengths and goal
          </button>
          {showSettings && (
            <div className="mt-4">
              <FocusSettingsForm settings={settings} onChange={setSettings} />
              {timer && <p className="text-sm text-gray-600">The session under way keeps its length.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
