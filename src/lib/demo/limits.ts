import { rateLimit } from "@/lib/rateLimit"
import { DEMO_MS } from "."

/** In one demo, with what its pages ask by themselves. */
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
  if (await isLarger(sent, MOST_BYTES)) return 413
  const id = sent.auth?.user?.id
  return id && !rateLimit(`demo:changes:${id}`, CHANGES).allowed ? 429 : null
}

/** It says how large it is, or is read until it is too large: Next.js sends some on without saying. */
async function isLarger({ headers, body }: Sent, than: number) {
  const said = headers.get("content-length")
  if (said !== null) return !(Number(said) <= than)
  const reader = body?.getReader()
  let size = 0
  while (reader && size <= than) {
    const { done, value } = await reader.read()
    if (done) return false
    size += value.byteLength
  }
  return size > than
}
