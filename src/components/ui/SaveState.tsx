import type { useAutosave } from "@/hooks/useAutosave"

interface SaveStateProps extends ReturnType<typeof useAutosave> {
  /** Why it cannot be saved as it is, if so. */
  wrong?: string
  className?: string
}

/** Whether what was typed is saved, in a form that sees to that by itself. */
export default function SaveState({ state, error, flush, wrong, className = "" }: SaveStateProps) {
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
        </p>
      )}
    </div>
  )
}
