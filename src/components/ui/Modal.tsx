"use client"

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

interface ModalProps {
  /** What it is, for a screen reader. */
  label: string
  onClose: () => void
  /** The width and padding of the box. */
  className?: string
  children: ReactNode
}

/** Whether the box around this holds anything that would be lost. */
const Unsaved = createContext({ current: false })

/**
 * For a form in a Modal: all that it holds. The Modal asks before it throws away
 * what is not as it was at first, however it came to be: typed, chosen with a button
 * or filled in by the AI.
 */
export function useUnsaved(values: unknown) {
  const unsaved = useContext(Unsaved)
  const now = JSON.stringify(values)
  const [first] = useState(now)
  useEffect(() => {
    unsaved.current = now !== first
    return () => {
      unsaved.current = false
    }
  }, [unsaved, now, first])
}

/**
 * A box in front of the page. Render it to open it. Escape and a click beside it
 * close it, after asking if that would throw away something (see useUnsaved).
 *
 * It hangs at the end of the body, not in what opened it: in a task card it was as
 * faded as the card of a completed task.
 *
 * The browser's own <dialog> would need less code, but puts everything else out of
 * reach, also a reminder that comes in meanwhile (`data-over-modals`).
 */
export default function Modal({ label, onClose, className = "", children }: ModalProps) {
  const backdrop = useRef<HTMLDivElement>(null)
  const [opener] = useState(() => document.activeElement)
  const unsaved = useRef(false)
  const pressed = useRef<EventTarget | null>(null)

  useEffect(() => {
    const self = backdrop.current!
    const page = [...document.body.children].filter(
      (el) => el !== self && !el.hasAttribute("inert") && !el.hasAttribute("data-over-modals"),
    )
    page.forEach((el) => el.setAttribute("inert", ""))
    if (!self.contains(document.activeElement)) (self.firstElementChild as HTMLElement).focus()
    return () => {
      page.forEach((el) => el.removeAttribute("inert"))
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true })
    }
  }, [opener])

  const leave = () => {
    if (!unsaved.current || confirm("Discard your changes?")) onClose()
  }

  // On the document, for a button that disables itself when used leaves the focus
  // nowhere. Out of reach itself, there is another one in front of this one.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !backdrop.current!.hasAttribute("inert")) leave()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  })

  return createPortal(
    <div
      ref={backdrop}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onPointerDown={(e) => {
        // To React this is still inside the card that opened it, and a drag over the
        // text in here dragged the card.
        e.stopPropagation()
        pressed.current = e.target
      }}
      onClick={(e) => {
        // A selection dragged out of the box also ends in a click here.
        if (e.target === e.currentTarget && pressed.current === e.target) leave()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`max-h-[90vh] w-full overflow-y-auto rounded-lg bg-white shadow-xl outline-none ${className}`}
      >
        <Unsaved.Provider value={unsaved}>{children}</Unsaved.Provider>
      </div>
    </div>,
    document.body,
  )
}
