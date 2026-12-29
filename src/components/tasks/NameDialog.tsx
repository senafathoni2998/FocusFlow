"use client"

import { useState } from "react"
import { answered } from "@/lib/answered"
import FormError from "@/components/ui/FormError"
import Modal, { useUnsaved } from "@/components/ui/Modal"
import { useT } from "@/lib/i18n/client"

const COLOURS: [string, string][] = [
  ["Gray", "#6b7280"], ["Red", "#dc2626"], ["Orange", "#ea580c"], ["Amber", "#d97706"], ["Green", "#16a34a"],
  ["Teal", "#0d9488"], ["Blue", "#2563eb"], ["Purple", "#7c3aed"], ["Pink", "#db2777"],
]

interface NameDialogProps {
  /** "list" or "tag" */
  what: string
  name: string
  color?: string | null
  /** What becomes of the tasks when it is deleted. */
  onDelete: { says: string; run: () => Promise<{ error?: string }> }
  onSave: (changed: { name: string; color: string | null }) => Promise<{ error?: string }>
  onClose: () => void
}

/** The name and colour of a list or a tag. */
export default function NameDialog(props: NameDialogProps) {
  const t = useT()
  return (
    <Modal label={t(props.what === "list" ? "Edit list" : "Edit tag")} onClose={props.onClose} className="max-w-sm p-5">
      <Form {...props} />
    </Modal>
  )
}

function Form({ what, name: was, color: had, onDelete, onSave, onClose }: NameDialogProps) {
  const t = useT()
  const [name, setName] = useState(was)
  const [color, setColor] = useState(had ?? null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useUnsaved({ name, color })

  const see = async (asked: Promise<{ error?: string }>) => {
    setBusy(true)
    const res = await answered(asked)
    setBusy(false)
    if (res.error) setError(res.error)
    else onClose()
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void see(onSave({ name: name.trim(), color }))
      }}
      className="space-y-4"
    >
      <FormError message={error} />
      <div>
        <label htmlFor="edit-name" className="block text-sm font-medium text-gray-700 mb-1">
          {t(what === "list" ? "Name of the list" : "Name of the tag")}
        </label>
        <input
          id="edit-name"
          autoFocus
          required
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full px-3 py-2 text-gray-800 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none"
        />
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-gray-700 mb-1">{t("Colour")}</legend>
        <div className="flex flex-wrap gap-2">
          {COLOURS.map(([label, value]) => (
            <label key={value} className="cursor-pointer">
              <input
                type="radio"
                name="colour"
                aria-label={t(label)}
                checked={color === value}
                onChange={() => setColor(value)}
                className="sr-only peer"
              />
              <span
                className="block w-8 h-8 rounded-full border-4 border-white peer-checked:ring-2 peer-focus-visible:ring-4 ring-gray-900"
                style={{ backgroundColor: value }}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (window.confirm(onDelete.says)) void see(onDelete.run())
          }}
          className="mr-auto text-sm text-danger-700 hover:underline disabled:opacity-50"
        >
          {t(what === "list" ? "Delete list" : "Delete tag")}
        </button>
        <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-700 rounded-lg hover:bg-gray-100">
          {t("Cancel")}
        </button>
        <button
          type="submit"
          disabled={busy || !name.trim()}
          className="px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50"
        >
          {t("Save")}
        </button>
      </div>
    </form>
  )
}
