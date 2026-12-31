"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { POSSIBLE } from "@/lib/dateInput"
import { otherDays } from "@/lib/today"
import { useT } from "@/lib/i18n/client"

interface MoveMenuProps {
  /** Of the task. */
  title: string
  /** The day the task is on, if any, and the day it is. */
  day: string | null
  today: string
  /** Then it can't be without a date: its days are what it is. */
  repeats: boolean
  onMove: (to: string | null) => void
}

const BOX = "absolute z-20 bg-white border border-gray-200 rounded-lg shadow-lg"
const ITEM =
  "w-full px-4 py-2.5 text-left text-sm text-gray-700 flex justify-between gap-4 hover:bg-gray-100 focus:bg-gray-100 outline-none"

/** Puts a task on another day without opening its form. */
export default function MoveMenu({ title, day, today, repeats, onMove }: MoveMenuProps) {
  const t = useT()
  const [open, setOpen] = useState<"days" | "date" | null>(null)
  const [above, setAbove] = useState(false)
  const [toRight, setToRight] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    box.current!.querySelector<HTMLElement>("[role=menuitem], input")!.focus()
    const onPress = (e: PointerEvent) => {
      if (!box.current!.contains(e.target as Node)) setOpen(null)
    }
    document.addEventListener("pointerdown", onPress)
    return () => document.removeEventListener("pointerdown", onPress)
  }, [open])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      setOpen(null)
      button.current!.focus()
      return
    }
    const items = [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]")]
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    items.at(to % items.length)!.focus()
  }

  const move = (to: string | null) => {
    setOpen(null)
    button.current!.focus() // until the page knows better
    onMove(to)
  }

  const place = `${above ? "bottom-full" : "top-full"} ${toRight ? "left-0" : "right-0"}`

  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={open ? onKeyDown : undefined}
      // Not without somewhere else to go: Safari gives a button no focus when it is clicked.
      onBlur={(e) => {
        if (e.relatedTarget && !box.current!.contains(e.relatedTarget)) setOpen(null)
      }}
    >
      <button
        ref={button}
        type="button"
        onClick={(e) => {
          // At the bottom of a phone it would end below the screen, under the chat button.
          const at = e.currentTarget.getBoundingClientRect()
          setAbove(innerHeight - at.bottom < 270)
          setToRight(at.right < 260) // on the left of the page it would begin outside it
          setOpen(open ? null : "days")
        }}
        aria-label={t("Move {title}", { title })}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        className="w-10 h-10 rounded-lg text-xl leading-none text-gray-500 hover:bg-gray-100 hover:text-gray-700"
      >
        ⋯
      </button>

      {open === "days" && (
        <div
          role="menu"
          aria-label={t("Move {title}", { title })}
          className={`${BOX} ${place} w-60 py-1`}
        >
          {otherDays(today)
            .filter((other) => other.day !== day)
            .map((other) => (
              <button key={other.day} type="button" role="menuitem" onClick={() => move(other.day)} className={ITEM}>
                <span>{t(other.label)}</span>
                <span className="text-gray-500">{t.day(other.day)}</span>
              </button>
            ))}
          <button type="button" role="menuitem" onClick={() => setOpen("date")} className={ITEM}>
            {t("Pick a date…")}
          </button>
          {!repeats && day && (
            <button type="button" role="menuitem" onClick={() => move(null)} className={ITEM}>
              {t("No date")}
            </button>
          )}
        </div>
      )}

      {open === "date" && (
        // Not at once when the date changes: one that is being typed is complete all
        // the time, in the year 0002, then 0020.
        <form
          onSubmit={(e) => {
            e.preventDefault()
            move(new FormData(e.currentTarget).get("date") as string)
          }}
          className={`${BOX} ${place} p-3 flex gap-2`}
        >
          <input
            type="date"
            {...POSSIBLE}
            name="date"
            required
            defaultValue={day ?? today}
            aria-label={t("New date for {title}", { title })}
            className="px-2 py-1.5 text-sm text-gray-900 border border-gray-300 rounded-lg"
          />
          <button
            type="submit"
            className="px-3 py-1.5 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition"
          >
            {t("Move")}
          </button>
        </form>
      )}
    </div>
  )
}
