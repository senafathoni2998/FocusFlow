import Message from "@/components/ui/Message"
import { HOME } from "@/lib/home"

export default function NotFound() {
  return (
    <Message title="There is no such page" action={{ label: "Go to Today", href: HOME }}>
      The address may have a mistake in it, or the page is gone.
    </Message>
  )
}
