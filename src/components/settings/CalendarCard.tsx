"use client"

import { useState } from "react"
import { makeCalendarLink, removeCalendarLink } from "@/app/actions/calendar"
import Card from "@/components/ui/Card"
import { answered } from "@/lib/answered"
import { useT } from "@/lib/i18n/client"

const BUTTON = "rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"

/** The tasks with a date, for a calendar app to subscribe to. */
export default function CalendarCard({ link: fromServer }: { link: string | null }) {
  const t = useT()
  const [link, setLink] = useState(fromServer)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; error?: boolean } | null>(null)

  const change = async (action: Promise<{ link?: string; error?: string }>) => {
    setBusy(true)
    setSaid(null)
    const res = await answered(action)
    setBusy(false)
    if (res.error) return setSaid({ text: t.said(res.error), error: true })
    setLink(("link" in res && res.link) || null)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!)
      setSaid({ text: t("Copied.") })
    } catch {
      setSaid({ text: t("Couldn't copy. Select the link and copy it yourself."), error: true })
    }
  }

  return (
    <Card className="mt-6 p-6">
      <h2 className="text-lg font-semibold text-gray-900">{t("Calendar link")}</h2>
      <p className="mt-1 text-sm text-gray-600">
        {t(
          "See your tasks with a date in another calendar. In Google Calendar, add it under “From URL”. Google looks again only every few hours, so a change takes a while to show there. Only titles and dates are in it, no notes.",
        )}
      </p>
      <p className="mt-2 text-sm text-gray-600">
        {t("Whoever has the link can read the titles of your tasks. A new link, or Stop, makes the old one stop working.")}
      </p>

      {link ? (
        <>
          <input
            type="text"
            readOnly
            aria-label={t("Calendar link")}
            value={link}
            onFocus={(e) => e.target.select()}
            className="mt-4 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-800"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={copy} className={BUTTON}>
              {t("Copy")}
            </button>
            <button type="button" onClick={() => change(makeCalendarLink())} disabled={busy} className={BUTTON}>
              {t("New link")}
            </button>
            <button type="button" onClick={() => change(removeCalendarLink())} disabled={busy} className={BUTTON}>
              {t("Stop")}
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => change(makeCalendarLink())}
          disabled={busy}
          className="mt-4 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
        >
          {t("Make a link")}
        </button>
      )}
      {said && (
        <p role={said.error ? "alert" : "status"} className={`mt-3 text-sm ${said.error ? "text-danger-700" : "text-success-700"}`}>
          {said.text}
        </p>
      )}
    </Card>
  )
}
