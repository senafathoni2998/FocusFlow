"use client"

import type { ButtonHTMLAttributes } from "react"
import { useT } from "@/lib/i18n/client"

const RING: Record<string, string> = {
  high: "border-danger-600 group-hover:bg-danger-50",
  medium: "border-warning-600 group-hover:bg-warning-50",
  low: "border-success-600 group-hover:bg-success-50",
  none: "border-gray-500 group-hover:bg-gray-100",
}

interface FinishButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  title: string
  priority: string
  done?: boolean
}

/** The ring before a task, in the colour of its priority. */
export default function FinishButton({ title, priority, done, ...button }: FinishButtonProps) {
  const t = useT()
  return (
    <button type="button" aria-label={t(done ? "Reopen {title}" : "Finish {title}", { title })} {...button} title={undefined} className="p-2 rounded-lg shrink-0 group">
      <span
        className={`block w-6 h-6 rounded-full border-2 text-xs leading-5 ${
          done
            ? "border-success-500 bg-success-500 text-white"
            : `text-transparent group-hover:text-gray-500 ${RING[priority] ?? RING.none}`
        }`}
      >
        ✓
      </span>
    </button>
  )
}
