import { rateLimit } from "@/lib/rateLimit"
import { DEMO_MS } from "."

/** In one demo. */
const CHANGES = { limit: 1000, windowMs: DEMO_MS }
/** Nothing that is saved has an end to its length, and a demo is open to everybody. */
const MOST_BYTES = 10 * 1024

interface Sent {
  headers: Headers
  body: ReadableStream<Uint8Array> | null
  auth: { user?: { id?: string } } | null
}

/** For what a page sends (server actions): the status to refuse it with, or null. */
export async function tooMuch(sent: Sent): Promise<413 | 429 | null> {
  const size = await sizeOf(sent, MOST_BYTES)
  if (!(size <= MOST_BYTES)) return 413
  // "[]": nothing to save, so it only asks, as every open page does for reminders each minute.
  if (size <= 2) return null
  const id = sent.auth?.user?.id
  return id && !rateLimit(`demo:changes:${id}`, CHANGES).allowed ? 429 : null
}

/** As it says, or by reading it, no further than `enough`: Next.js sends some on without saying. */
async function sizeOf({ headers, body }: Sent, enough: number) {
  const said = headers.get("content-length")
  if (said !== null) return Number(said)
  const reader = body?.getReader()
  let size = 0
  while (reader && size <= enough) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
  }
  return size
}
