"use client"

/**
 * Which task is open is in the address, `?task=<id>`. So a reminder and the search lead
 * to a task from anywhere, a link can be kept, and Back closes it, as people expect on a
 * phone.
 */

/** Whether Back leads to the page without it. */
let pushed = false

const address = (id: string | null) => {
  const url = new URL(window.location.href)
  if (id) url.searchParams.set("task", id)
  else url.searchParams.delete("task")
  return url
}

export function openTask(id: string) {
  if (new URL(window.location.href).searchParams.has("task")) {
    window.history.replaceState(null, "", address(id)) // from one to the next is no step to go back
    return
  }
  window.history.pushState(null, "", address(id))
  pushed = true
}

export function closeTask() {
  if (pushed) window.history.back()
  else window.history.replaceState(null, "", address(null))
  pushed = false
}

/** The page went on without it: Back is no longer the way to close one. */
export function taskIsClosed() {
  pushed = false
}
