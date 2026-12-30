"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useSearchParams } from "next/navigation"
import { getTaskDetails } from "@/app/actions/tasks"
import { answered } from "@/lib/answered"
import { putBehind } from "@/lib/behind"
import { closeTask, taskIsClosed } from "@/lib/openTask"
import { useTaskUpdates } from "@/hooks/useTaskUpdates"
import TaskDetails, { type LoadedTask, type OpenForm } from "./TaskDetails"
import { useT } from "@/lib/i18n/client"

/** Beside the page from here on, and in front of it on anything smaller. */
const BESIDE = "(min-width: 1024px)"

/** The task that is open, on whatever page: see lib/openTask.ts. */
export default function TaskPanel() {
  const id = useSearchParams().get("task")
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  useEffect(() => {
    if (!id) taskIsClosed()
  }, [id])
  return mounted && id ? createPortal(<OpenTask key={id} id={id} />, document.body) : null
}

function OpenTask({ id }: { id: string }) {
  const t = useT()
  const panel = useRef<HTMLElement>(null)
  const [loaded, setLoaded] = useState<LoadedTask | null>(null)
  const [error, setError] = useState("")
  /** Counts how often the form starts over with what the server has. */
  const [round, setRound] = useState(0)
  const form = useRef<OpenForm>({ settle: async () => true, isTouched: () => false })
  /** The form shows something that is not so any more. */
  const stale = useRef(false)

  const load = useCallback(
    async ({ again = false } = {}) => {
      const res = await answered(getTaskDetails(id))
      if ("task" in res && res.task) {
        // Asked now, and not before the server was: somebody may have begun to type since.
        const atWork = panel.current?.contains(document.activeElement) || form.current.isTouched()
        setLoaded(res as LoadedTask)
        setError("")
        if (again) stale.current = !!atWork
        if (again && !atWork) setRound((n) => n + 1)
      } else {
        setError(res.error ?? "")
      }
    },
    [id],
  )
  useEffect(() => void load(), [load])

  // Changed elsewhere, by the assistant or from its line on the page. Not under the hands
  // of somebody who is at work in here.
  useTaskUpdates(
    ({ task }) => {
      if (task?.by !== "panel") void load({ again: true })
    },
    [load],
  )

  const close = useCallback(async () => {
    if (await form.current.settle()) closeTask()
  }, [])

  // The rest of the page makes room, or is out of reach on a phone.
  useEffect(() => {
    const self = panel.current!
    const opener = document.activeElement
    const wide = window.matchMedia(BESIDE)
    let undo = () => {}
    const place = () => {
      undo()
      undo = wide.matches ? () => {} : putBehind(self)
    }
    place()
    document.documentElement.style.setProperty("--panel", "26rem")
    document.documentElement.dataset.panel = "" // for `beside:`
    self.focus({ preventScroll: true })
    wide.addEventListener("change", place)
    return () => {
      wide.removeEventListener("change", place)
      undo()
      document.documentElement.style.removeProperty("--panel")
      delete document.documentElement.dataset.panel
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const here = panel.current!.contains(e.target as Node) || e.target === document.body
      if (e.key === "Escape" && here && !panel.current!.hasAttribute("inert")) void close()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [close])

  return (
    <aside
      ref={panel}
      aria-label={t("Task details")}
      tabIndex={-1}
      onBlur={(e) => {
        if (stale.current && !e.currentTarget.contains(e.relatedTarget)) void load({ again: true })
      }}
      className="fixed inset-0 z-50 flex flex-col bg-white outline-none lg:left-auto lg:top-0 lg:bottom-[var(--dock,0px)] lg:z-30 lg:w-[26rem] lg:border-l lg:border-gray-200"
    >
      {loaded ? (
        <TaskDetails
          key={round}
          {...loaded}
          asked={id}
          form={form}
          onStepsChanged={() => load()}
          onClose={close}
          onGone={closeTask}
        />
      ) : (
        <div className="p-5">
          <button type="button" onClick={closeTask} aria-label={t("Close")} className="float-right min-w-8 p-2 -m-2 text-gray-500 hover:text-gray-700">
            ✕
          </button>
          {error ? (
            <p role="alert" className="text-danger-700">
              {t.said(error)}{" "}
              <button type="button" onClick={() => load()} className="underline">
                {t("Try again")}
              </button>
            </p>
          ) : (
            <p className="text-gray-600">{t("Loading…")}</p>
          )}
        </div>
      )}
    </aside>
  )
}
