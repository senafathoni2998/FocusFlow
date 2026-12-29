"use client"

import { useSyncExternalStore } from "react"

export interface Note {
  text: string
  /** Takes it back. When its answer has an error, it is offered once more. */
  undo?: () => unknown
  error?: boolean
}

let current: Note | null = null
const readers = new Set<() => void>()

/**
 * Say at the bottom of the page what has just happened, with a way back, or what went
 * wrong. One at a time: the last thing that was done is what can be taken back. Not in a
 * component, because the page that it is about may be left meanwhile.
 */
export function showNote(note: Note | null) {
  current = note && note.undo ? { ...note, undo: once(note.undo) } : note
  readers.forEach((read) => read())
}

/** Takes the note away as well. It can be taken back once. */
const once = (undo: () => unknown) => async () => {
  showNote(null)
  const { error } = ((await undo()) ?? {}) as { error?: string }
  // Not in place of what is said about something else that was done meanwhile.
  if (error && (!current || current.error)) showNote({ text: error, undo, error: true })
}

export const sayError = (text: string) => showNote({ text, error: true })

export function useNote() {
  return useSyncExternalStore(
    (read) => {
      readers.add(read)
      return () => readers.delete(read)
    },
    () => current,
    () => null,
  )
}
