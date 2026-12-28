"use client"

import { useEffect } from "react"
import Message from "@/components/ui/Message"
import { HOME } from "@/lib/home"

/** In place of a page that could not be made. What is around it, such as the menu, stays. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error])
  return (
    <Message title="This page didn't load" retry={reset} action={{ label: "Go to Today", href: HOME }}>
      <p>Your data is safe: nothing was changed by this. Try again in a moment.</p>
      {error.digest && <p className="mt-2 text-sm">In the log of the server this is error {error.digest}.</p>}
    </Message>
  )
}
