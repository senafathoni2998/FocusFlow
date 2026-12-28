"use client"

import { useEffect, useState } from "react"
import { showNote, useNote } from "@/lib/note"
import { useT } from "@/lib/i18n/client"

const onClose = () => showNote(null)

/**
 * What has just happened, at the bottom of the page, with a way back.
 *
 * It goes by itself, though not while somebody is about to use it. What went wrong
 * stays until it was read.
 */
export default function NoteBar() {
  const t = useT()
  const note = useNote()
  const [held, setHeld] = useState(false)
  const undo = note?.undo

  // A note that goes from under the mouse does not say so.
  useEffect(() => setHeld(false), [note])

  useEffect(() => {
    if (!note || note.error || held) return
    const id = setTimeout(onClose, 8_000)
    return () => clearTimeout(id)
  }, [note, held])

  useEffect(() => {
    if (!undo) return
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.("input, textarea, select")
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault()
        undo()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [undo])

  return (
    <div data-over-modals // it is about what was just done in one
      className="fixed inset-x-4 lg:left-[calc(1rem+var(--menu,0px))] lg:right-[calc(1rem+var(--panel,0px))] bottom-24 sm:bottom-6 mb-[var(--dock,0px)] z-[60] flex justify-center pointer-events-none">
      {/* There before it has something to say, or a screen reader says nothing. */}
      <div role="status">
        {note && !note.error && (
          <div
            onMouseEnter={() => setHeld(true)}
            onMouseLeave={() => setHeld(false)}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
            className="pointer-events-auto max-w-lg flex items-center gap-4 pl-4 pr-2 py-2 bg-gray-900 text-white text-sm rounded-lg shadow-lg"
          >
            <span className="min-w-0 break-words">{t.said(note.text)}</span>
            {undo && (
              <button
                type="button"
                onClick={undo}
                className="shrink-0 px-3 py-1.5 font-semibold text-primary-200 rounded hover:bg-white/10"
              >
                {t("Undo")}
              </button>
            )}
          </div>
        )}
      </div>
      {note?.error && (
        <div
          role="alert"
          className="pointer-events-auto max-w-lg flex items-center gap-4 pl-4 pr-2 py-2 bg-danger-50 border border-danger-200 text-danger-700 text-sm rounded-lg shadow-lg"
        >
          <span className="min-w-0 break-words">{t.said(note.text)}</span>
          {undo && (
            <button type="button" onClick={undo} className="shrink-0 px-3 py-1.5 font-semibold rounded hover:bg-danger-100">
              {t("Try again")}
            </button>
          )}
          <button type="button" onClick={onClose} className="shrink-0 px-3 py-1.5 font-semibold rounded hover:bg-danger-100">
            {t("Dismiss")}
          </button>
        </div>
      )}
    </div>
  )
}
