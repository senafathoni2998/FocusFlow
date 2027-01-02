import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { ApiError } from "@/lib/apiResponse"
import { isDemo, NOT_IN_DEMO } from "@/lib/demo"
import { IMPORT_FAILED, IMPORT_MAX_BYTES, NOT_AN_EXPORT, TOO_LARGE } from "@/lib/exportFile"
import { importExport } from "@/lib/services/importService"

export const runtime = "nodejs"

const no = (error: string, status: number) => NextResponse.json({ error }, { status })

/** POST /api/import — add an export (GET /api/export) to this account. */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return no("Unauthorized", 401)
  if (isDemo()) return no(NOT_IN_DEMO, 403)

  try {
    const body = await readAtMost(req, IMPORT_MAX_BYTES)
    if (body === null) return no(TOO_LARGE, 413)
    let data: unknown
    try {
      data = JSON.parse(body)
    } catch {
      return no(NOT_AN_EXPORT, 400)
    }
    return NextResponse.json(await importExport(session.user.id, data))
  } catch (error) {
    if (error instanceof ApiError) return no(error.message, error.status)
    console.error("[import] Failed:", error)
    return no(IMPORT_FAILED, 500)
  }
}

/** The body, or null when it is larger than that. What is said beforehand need not be true. */
async function readAtMost(req: Request, max: number): Promise<string | null> {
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
