"use client"

import type { useAutosave } from "@/hooks/useAutosave"
import { useT } from "@/lib/i18n/client"

interface SaveStateProps extends Pick<ReturnType<typeof useAutosave>, "state" | "error" | "flush"> {
  /** Why it cannot be saved as it is, if so. */
  wrong?: string
  /** Leaves the form as it is, for when it can't be saved at all. */
  onGiveUp?: () => void
  className?: string
}

/** Whether what was typed is saved, in a form that sees to that by itself. */
export default function SaveState({ state, error, flush, wrong, onGiveUp, className = "" }: SaveStateProps) {
  const t = useT()
  return (
    <div className={className}>
      <p role="status" className="min-h-5 text-xs text-gray-600">
        {wrong || { saved: t("Saved"), waiting: t("Saving…"), saving: t("Saving…"), failed: "" }[state]}
      </p>
      {state === "failed" && (
        <p role="alert" className="mb-2 px-3 py-2 text-sm bg-danger-50 border border-danger-200 text-danger-700 rounded-lg">
          {t("Not saved.")} {t.said(error)}{" "}
          <button type="button" onClick={() => flush()} className="font-semibold underline">
            {t("Try again")}
          </button>
          {onGiveUp && (
            <>
              {` ${t("or")} `}
              <button type="button" onClick={onGiveUp} className="font-semibold underline">
                {t("close without saving")}
              </button>
            </>
          )}
        </p>
      )}
    </div>
  )
}
