"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

interface ModalProps {
  /** What it is, for a screen reader. */
  label: string
  onClose: () => void
  /** The width and padding of the box. */
  className?: string
  children: ReactNode
}

/**
 * A box in front of the page. Render it to open it. Escape and a click beside it
 * close it, after asking if that would throw away something typed.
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
  // The fields the user has been in, and what they said at first.
  const visited = useRef(new Map<HTMLInputElement, string>())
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
    const typed = [...visited.current].some(([field, first]) => field.isConnected && field.value !== first)
    if (!typed || confirm("Discard your changes?")) onClose()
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
      onFocus={({ target }) => {
        const field = target as HTMLInputElement
        if (field.form && !visited.current.has(field)) visited.current.set(field, field.value)
      }}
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
        {children}
      </div>
    </div>,
    document.body,
  )
}
