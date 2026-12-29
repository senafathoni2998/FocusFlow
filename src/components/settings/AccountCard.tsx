"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { saveSettings } from "@/app/actions/settings"
import Card from "@/components/ui/Card"
import SaveState from "@/components/ui/SaveState"
import { useAutosave } from "@/hooks/useAutosave"
import { answered } from "@/lib/answered"
import { currentEndpoint } from "@/lib/pushClient"
import { useT } from "@/lib/i18n/client"

const FIELD = "block w-full max-w-sm mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-800"
const LABEL = "block text-sm font-medium text-gray-700"

const signOutOthers = async (given: { password: string; newPassword?: string; keep?: string }): Promise<{ error?: string }> => {
  const res = await fetch("/api/sign-out-others", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(given),
  })
  // A proxy that turns it away answers with a page of its own.
  return res.json().catch(() => ({ error: "Could not change that. Try again." }))
}

/** Who it is, and what to do when somebody else may know the password or have the phone. */
export default function AccountCard({ name: fromServer, email }: { name: string; email: string }) {
  const t = useT()
  const router = useRouter()
  const [name, setName] = useState(fromServer)
  const saving = useAutosave<{ name: string }>({ name: name.trim() }, saveSettings)
  const [password, setPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; error?: boolean } | null>(null)

  const signOut = async (changed?: string) => {
    setBusy(true)
    setSaid(null)
    const keep = (await currentEndpoint().catch(() => null)) ?? undefined
    const { error } = await answered(signOutOthers({ password, newPassword: changed, keep }))
    setBusy(false)
    if (error) return setSaid({ text: error, error: true })
    setPassword("")
    setNewPassword("")
    setSaid({ text: t(changed ? "Your password is changed. Every other device is signed out." : "Every other device is signed out.") })
    router.refresh() // the calendar link is gone
  }

  return (
    <Card className="mt-6 p-6">
      <h2 className="text-lg font-semibold text-gray-900">{t("Account")}</h2>
      <p className="mt-1 text-sm text-gray-600">{email}</p>

      <label className={`${LABEL} mt-4`}>
        {t("Name")}
        <input
          type="text"
          autoComplete="name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={FIELD}
        />
      </label>
      <SaveState {...saving} className="mt-1" />

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void signOut(newPassword)
        }}
        className="mt-4 space-y-3"
      >
        {/* For the password manager, which would keep the new one for nobody. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <label className={LABEL}>
          {t("Current password")}
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={FIELD}
          />
        </label>
        <label className={LABEL}>
          {t("New password")}
          <input
            type="password"
            autoComplete="new-password"
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={FIELD}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={busy || !password || !newPassword}
            className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
          >
            {t("Change password")}
          </button>
          <button
            type="button"
            onClick={() => signOut()}
            disabled={busy || !password}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {t("Only sign out other devices")}
          </button>
        </div>
        <p className="text-sm text-gray-600">{t("Both sign out every other browser and phone, and stop the calendar link. This browser stays.")}</p>
        {said && (
          <p role={said.error ? "alert" : "status"} className={`text-sm ${said.error ? "text-danger-700" : "text-success-700"}`}>
            {t.said(said.text)}
          </p>
        )}
      </form>
    </Card>
  )
}
