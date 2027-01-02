/**
 * What was sent, or null when it is larger than `max` bytes. It is read into memory as a whole,
 * so without an end to it a few large ones together could fill that. What a request says of its
 * own length need not be true.
 */
export async function readAtMost(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get("content-length")) > max) return null
  const parts: Uint8Array[] = []
  let size = 0
  const reader = req.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    parts.push(value)
  }
  return Buffer.concat(parts).toString("utf8")
}
