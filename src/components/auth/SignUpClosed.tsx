"use client"

import Message from "@/components/ui/Message"
import { useT } from "@/lib/i18n/client"

/** What stands in place of the form on a server that takes no new accounts. */
export default function SignUpClosed({ why }: { why: string }) {
  const t = useT()
  return (
    <Message title={t("No new accounts here")} action={{ label: t("Sign in"), href: "/auth/signin" }}>
      {t.said(why)}
    </Message>
  )
}
