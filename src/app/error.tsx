"use client"

import { useEffect } from "react"
import Message from "@/components/ui/Message"
import { HOME } from "@/lib/home"
import { useT } from "@/lib/i18n/client"

/** In place of a page that could not be made. What is around it, such as the menu, stays. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT()
  useEffect(() => console.error(error), [error])
  return (
    <Message title={t("This page didn't load")} retry={reset} action={{ label: t("Go to Today"), href: HOME }}>
      <p>{t("Your data is safe: nothing was changed by this. Try again in a moment.")}</p>
      {error.digest && <p className="mt-2 text-sm">{t("In the log of the server this is error {digest}.", { digest: error.digest })}</p>}
    </Message>
  )
}
