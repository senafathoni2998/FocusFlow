"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import type { Habit } from "@/types/habit"
import { archiveHabit, checkInHabit, deleteHabit, getArchivedHabits } from "@/app/actions/habits"
import { useAheadOfServer } from "@/hooks/useAheadOfServer"
import { useToday } from "@/hooks/useToday"
import { answered } from "@/lib/answered"
import HabitRow from "./HabitRow"
import HabitForm from "./HabitForm"
import HabitDetail from "./HabitDetail"
import Modal from "@/components/ui/Modal"

const utcKey = (d: Date | string) => {
  const dt = new Date(d)
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`
}

const todayLocalParts = () => {
  const n = new Date()
  return { y: n.getFullYear(), m: n.getMonth(), d: n.getDate() }
}

export default function HabitBoard({ habits }: { habits: Habit[] }) {
  const router = useRouter()
  const [localHabits, setLocalHabits, settle] = useAheadOfServer(habits)
  useToday() // The rows ask for the time as they are drawn: draw them again on a new day.
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<Habit | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [detailHabit, setDetailHabit] = useState<Habit | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [archivedHabits, setArchivedHabits] = useState<Habit[]>([])
  /** What is said in place of the archive, while there is none to show. */
  const [archiveNote, setArchiveNote] = useState("Loading…")

  // Load the archived list when the section opens, and refresh it whenever the
  // active list changes — a habit just archived has to leave one and join the
  // other without a reload.
  useEffect(() => {
    if (!showArchived) return
    let cancelled = false
    answered(getArchivedHabits()).then((h) => {
      if (cancelled) return
      if (Array.isArray(h)) setArchivedHabits(h as Habit[])
      setArchiveNote("error" in h ? h.error : "No archived habits.")
    })
    return () => {
      cancelled = true
    }
  }, [showArchived, localHabits])

  const handleRestore = useCallback(
    async (habitId: string) => {
      setBusyId(habitId)
      if (await settle(archiveHabit(habitId, false))) {
        setArchivedHabits((prev) => prev.filter((h) => h.id !== habitId))
      }
      setBusyId(null)
    },
    [settle]
  )

  // Keep an open detail panel's habit fresh (so its heatmap/stats reflect a
  // check-in made behind it); close it if the habit is gone.
  useEffect(() => {
    setDetailHabit((cur) => (cur ? localHabits.find((h) => h.id === cur.id) ?? null : cur))
  }, [localHabits])

  const handleCheckIn = useCallback(
    (habitId: string, delta: number) => {
      const { y, m, d } = todayLocalParts()
      const todayDate = new Date(Date.UTC(y, m, d))
      const tKey = utcKey(todayDate)
      const dateStr = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`

      // Optimistic: adjust today's check-in in place.
      setLocalHabits((prev) =>
        prev.map((h) => {
          if (h.id !== habitId) return h
          const checkIns = [...(h.checkIns ?? [])]
          const idx = checkIns.findIndex((c) => utcKey(c.date) === tKey)
          if (idx >= 0) {
            const amt = Math.max(0, checkIns[idx].amount + delta)
            if (amt <= 0) checkIns.splice(idx, 1)
            else checkIns[idx] = { ...checkIns[idx], amount: amt }
          } else if (delta > 0) {
            checkIns.push({ id: `optim-${tKey}`, date: todayDate, amount: delta })
          }
          return { ...h, checkIns }
        })
      )

      setBusyId(habitId)
      settle(checkInHabit({ habitId, date: dateStr, delta })).then(() => setBusyId(null))
    },
    [setLocalHabits, settle]
  )

  const handleDelete = useCallback(
    (id: string) => {
      if (!window.confirm("Delete this habit and its history?")) return
      setLocalHabits((prev) => prev.filter((h) => h.id !== id))
      settle(deleteHabit(id))
    },
    [setLocalHabits, settle]
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Habits</h1>
          <p className="text-gray-600 mt-1">Build streaks, one check-in at a time</p>
        </div>
        <button
          onClick={() => {
            setEditing(null)
            setShowForm(true)
          }}
          className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-medium"
        >
          + New Habit
        </button>
      </div>

      {localHabits.length === 0 ? (
        <div className="text-center py-16 text-gray-500">
          No habits yet. Create one to start building streaks.
        </div>
      ) : (
        <div className="space-y-2">
          {localHabits.map((h) => (
            <HabitRow
              key={h.id}
              habit={h}
              busy={busyId === h.id}
              onCheckIn={(delta) => handleCheckIn(h.id, delta)}
              onEdit={() => {
                setEditing(h)
                setShowForm(true)
              }}
              onDelete={() => handleDelete(h.id)}
              onOpenDetail={() => setDetailHabit(h)}
            />
          ))}
        </div>
      )}

      {/* Archiving used to be a one-way trip from the UI: archiveHabit has always
          accepted `archived: false`, but nothing could LIST an archived habit, so
          the only way back was knowing its id. Goals already had this section. */}
      <div className="pt-4">
        <button
          type="button"
          onClick={() => setShowArchived((s) => !s)}
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          {showArchived ? "Hide archived" : "Show archived"}
        </button>

        {showArchived &&
          (archivedHabits.length === 0 ? (
            <p className="text-sm text-gray-400 mt-2">{archiveNote}</p>
          ) : (
            <div className="mt-2 space-y-2">
              {archivedHabits.map((h) => (
                <div
                  key={h.id}
                  className="flex items-center gap-3 bg-gray-50 rounded-lg border border-gray-200 p-3"
                >
                  <span className="text-xl" aria-hidden="true">
                    {h.icon}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-700 truncate">{h.name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestore(h.id)}
                    disabled={busyId === h.id}
                    className="text-sm text-primary-600 hover:text-primary-800 disabled:opacity-50"
                  >
                    {busyId === h.id ? "Restoring…" : "Restore"}
                  </button>
                </div>
              ))}
            </div>
          ))}
      </div>

      {showForm && (
        <Modal
          label={editing ? "Edit habit" : "New habit"}
          onClose={() => setShowForm(false)}
          className="max-w-md p-6"
        >
          <h2 className="text-2xl font-bold text-gray-900 mb-4">{editing ? "Edit Habit" : "New Habit"}</h2>
          <HabitForm
            habit={editing ?? undefined}
            onClose={() => setShowForm(false)}
            onSaved={() => router.refresh()}
          />
        </Modal>
      )}

      {detailHabit && <HabitDetail habit={detailHabit} onClose={() => setDetailHabit(null)} />}
    </div>
  )
}
