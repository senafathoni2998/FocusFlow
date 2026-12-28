"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Card from "@/components/ui/Card"
import { answered } from "@/lib/answered"
import { useT } from "@/lib/i18n/client"
import {
  countsOf,
  countsText,
  IMPORT_FAILED,
  IMPORT_MAX_BYTES,
  NOT_AN_EXPORT,
  TOO_LARGE,
  type Counts,
  type Imported,
} from "@/lib/exportFile"

const send = async (body: string): Promise<Imported | { error: string }> => {
  const res = await fetch("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body })
  // A proxy that turns it away answers with a page of its own.
  const said = await res.json().catch(() => null)
  return said ?? { error: res.status === 413 ? TOO_LARGE : IMPORT_FAILED }
}

/** Add what a downloaded file holds (DataExportCard) to this account. */
export default function ImportCard() {
  const t = useT()
  const router = useRouter()
  const [chosen, setChosen] = useState<{ body: string; counts: Counts } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [done, setDone] = useState<Imported | null>(null)

  const choose = async (file?: File) => {
    setChosen(null)
    setError("")
    setDone(null)
    if (!file) return
    if (file.size > IMPORT_MAX_BYTES) return setError(TOO_LARGE)
    try {
      const body = await file.text()
      const counts = countsOf(JSON.parse(body))
      if (!counts) return setError(NOT_AN_EXPORT)
      setChosen({ body, counts })
    } catch {
      setError(NOT_AN_EXPORT)
    }
  }

  const add = async () => {
    setBusy(true)
    setError("")
    const res = await answered(send(chosen!.body))
    setBusy(false)
    if ("error" in res) return setError(res.error)
    setChosen(null)
    setDone(res)
    router.refresh()
  }

  return (
    <Card className="mt-6 p-6">
      <h2 className="text-lg font-semibold text-gray-900">{t("Import")}</h2>
      <p className="mt-1 text-sm text-gray-600">
        {t(
          "Add the tasks, lists, habits and the rest of a file from “Download my data” to this account. Nothing here is changed or deleted, and what is there already is not added again.",
        )}
      </p>

      <label className="mt-4 block text-sm font-medium text-gray-700">
        {t("Export file")}
        <input
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = "" // or the same file could not be chosen again
          }}
          className="mt-1 block w-full text-sm text-gray-700 file:mr-3 file:rounded-lg file:border file:border-gray-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:text-gray-700"
        />
      </label>

      {chosen && (
        <>
          <p className="mt-3 text-sm text-gray-700">
            {t("In this file: {what}.", { what: countsText(chosen.counts, t) || t("nothing") })}
          </p>
          <button
            type="button"
            onClick={add}
            disabled={busy}
            className="mt-3 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
          >
            {busy ? t("Adding…") : t("Add to this account")}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger-700">
          {t.said(error)}
        </p>
      )}
      {done && (
        <div role="status" className="mt-3 text-sm text-gray-700">
          <p className="text-success-700">
            {countsText(done.added, t) ? t("Added {what}.", { what: countsText(done.added, t) }) : t("Nothing new to add.")}
          </p>
          {countsText(done.already, t) && <p>{t("There already: {what}.", { what: countsText(done.already, t) })}</p>}
          {done.unreadable > 0 && (
            <p>
              {t.count(
                done.unreadable,
                "1 entry could not be read and was left out.",
                "{n} entries could not be read and were left out.",
              )}
            </p>
          )}
        </div>
      )}
    </Card>
  )
}
