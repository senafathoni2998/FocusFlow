"use client"

import Message from "@/components/ui/Message"
import { HOME } from "@/lib/home"
import { useT } from "@/lib/i18n/client"

export default function NotFound() {
  const t = useT()
  return (
    <Message title={t("There is no such page")} action={{ label: t("Go to Today"), href: HOME }}>
      {t("The address may have a mistake in it, or the page is gone.")}
    </Message>
  )
}
