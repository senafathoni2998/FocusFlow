"use client"

import { useT } from "@/lib/i18n/client"

/**
 * Why a form was not saved. It stays in sight while the form scrolls: on a laptop the
 * button that was pressed is a screen away from here, and seemed to do nothing.
 */
export default function FormError({ message }: { message: string }) {
  const t = useT()
  if (!message) return null
  return (
    <div
      role="alert"
      className="sticky top-0 z-10 bg-danger-50 border border-danger-200 text-danger-700 px-4 py-3 rounded-lg"
    >
      {t.said(message)}
    </div>
  )
}
