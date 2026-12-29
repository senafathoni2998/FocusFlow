"use client"

import "./globals.css"
import PageError from "./error"
import type { Language } from "@/lib/i18n"
import { LanguageProvider } from "@/lib/i18n/client"

/** For when even the layout could not be made. It has to bring its own page. */
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  // The layout, which knows the language, is what failed: ask the browser itself.
  const told = typeof document === "undefined" ? undefined : /(?:^|; )lang=(en|id)/.exec(document.cookie)?.[1]
  const wanted = typeof navigator === "undefined" ? "" : navigator.language
  const language = (told as Language | undefined) ?? (/^(id|in)\b/i.test(wanted) ? "id" : "en")

  return (
    <html lang={language}>
      <body className="antialiased">
        <title>FocusFlow</title>
        <LanguageProvider language={language}>
          <PageError {...props} />
        </LanguageProvider>
      </body>
    </html>
  )
}
