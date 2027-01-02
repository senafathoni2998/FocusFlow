"use client"

import { useState } from "react"
import { getProviders, signIn } from "next-auth/react"
import { HOME } from "@/lib/home"
import { useT } from "@/lib/i18n/client"

/** The way into a demo. It is no link: whatever follows links would leave an account behind. */
export default function StartDemo() {
  const t = useT()
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState(false)

  const start = async () => {
    setStarting(true)
    setFailed(false)
    try {
      // signIn() asks for these too, and without them leaves for an error page.
      const result = (await getProviders()) && (await signIn("demo", { redirect: false }))
      // By loading the page, as after signing in: see SignInForm.
      if (result && !result.error) return window.location.replace(HOME)
    } catch {}
    setFailed(true)
    setStarting(false)
  }

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={starting}
        className="px-6 py-3 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 transition-colors"
      >
        {t(starting ? "Getting it ready…" : "Try the demo")}
      </button>
      {failed && (
        <p role="alert" className="mt-5 text-sm text-danger-700">
          {t("The demo can't start right now. Try again in a little while.")}
        </p>
      )}
      <p className="mx-auto mt-5 max-w-md text-sm text-gray-600 text-balance">
        {t("No account needed. You get sample data of your own to play with, and all of it is deleted after 3 hours.")}
      </p>
    </>
  )
}
