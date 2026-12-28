"use client"

import type { ReactNode } from "react"
import { useT } from "@/lib/i18n/client"

const BUTTON = "px-4 py-2 rounded-lg text-sm font-medium"

interface MessageProps {
  title: string
  children: ReactNode
  /** What to do about it, if that is something here. */
  retry?: () => void
  /** Where to go instead. By loading the page: whatever is wrong with this one stays behind. */
  action: { label: string; href: string }
}

/** A page that has nothing to show but why, and where to go from there. */
export default function Message({ title, children, retry, action }: MessageProps) {
  const t = useT()
  return (
    <main className="min-h-[70vh] flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md">
        <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
        <div className="mt-2 text-gray-600">{children}</div>
        <div className="mt-6 flex flex-wrap gap-2">
          {retry && (
            <button type="button" onClick={retry} className={`${BUTTON} bg-primary-600 text-white hover:bg-primary-700`}>
              {t("Try again")}
            </button>
          )}
          <a
            href={action.href}
            className={`${BUTTON} ${retry ? "border border-gray-300 text-gray-700 hover:bg-white" : "bg-primary-600 text-white hover:bg-primary-700"}`}
          >
            {action.label}
          </a>
        </div>
      </div>
    </main>
  )
}
