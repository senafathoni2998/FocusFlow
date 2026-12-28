import type { useAutosave } from "@/hooks/useAutosave"

interface SaveStateProps extends Pick<ReturnType<typeof useAutosave>, "state" | "error" | "flush"> {
  /** Why it cannot be saved as it is, if so. */
  wrong?: string
  /** Leaves the form as it is, for when it can't be saved at all. */
  onGiveUp?: () => void
  className?: string
}

/** Whether what was typed is saved, in a form that sees to that by itself. */
export default function SaveState({ state, error, flush, wrong, onGiveUp, className = "" }: SaveStateProps) {
  return (
    <div className={className}>
      <p role="status" className="min-h-5 text-xs text-gray-600">
        {wrong || { saved: "Saved", waiting: "Saving…", saving: "Saving…", failed: "" }[state]}
      </p>
      {state === "failed" && (
        <p role="alert" className="mb-2 px-3 py-2 text-sm bg-danger-50 border border-danger-200 text-danger-700 rounded-lg">
          Not saved. {error}{" "}
          <button type="button" onClick={() => flush()} className="font-semibold underline">
            Try again
          </button>
          {onGiveUp && (
            <>
              {" or "}
              <button type="button" onClick={onGiveUp} className="font-semibold underline">
                close without saving
              </button>
            </>
          )}
        </p>
      )}
    </div>
  )
}
