"use client"

import { useEffect } from "react"
import { signOut } from "next-auth/react"
import { UNREACHABLE } from "@/lib/answered"
import { useT } from "@/lib/i18n/client"

/**
 * Over every page of a demo. `at` is when it ends, as the visitor's clock shows it, and `left`
 * how long that is from now: by this clock it might seem over, and that one is the server's.
 */
export default function DemoBar({ at, left }: { at: string; left: number }) {
  const t = useT()

  useEffect(() => {
    // Or the next click would say "Unauthorized".
    const over = setTimeout(() => window.location.replace("/"), left)
    return () => clearTimeout(over)
  }, [left])

  return (
    <div className="flex items-center justify-center gap-4 border-b border-gray-200 bg-primary-100 px-4 py-2 text-sm text-primary-700">
      <span className="hidden sm:inline">{t("This is a demo with sample data. Everything in it is deleted at {time}.", { time: at })}</span>
      <span className="sm:hidden">{t("Demo. Deleted at {time}.", { time: at })}</span>
      <button
        type="button"
        onClick={() => signOut({ callbackUrl: "/" }).catch(() => alert(t(UNREACHABLE)))}
        className="whitespace-nowrap py-1 font-medium underline underline-offset-4"
      >
        {t("End demo")}
      </button>
    </div>
  )
}
