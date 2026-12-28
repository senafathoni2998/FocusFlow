"use client"

import "./globals.css"
import PageError from "./error"

/** For when even the layout could not be made. It has to bring its own page. */
export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <title>FocusFlow</title>
        <PageError {...props} />
      </body>
    </html>
  )
}
