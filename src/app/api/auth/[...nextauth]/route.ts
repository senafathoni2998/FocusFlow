import { NextRequest } from "next/server"
import { WITHOUT_ACCOUNT } from "@/lib/apiResponse"
import { handlers } from "@/lib/auth"
import { readAtMost } from "@/lib/readAtMost"

export const { GET } = handlers

/** Auth.js reads all that it is sent, and anybody can send it something. */
export async function POST(req: NextRequest) {
  const body = await readAtMost(req, WITHOUT_ACCOUNT)
  if (body === null) return new Response(null, { status: 413 })
  return handlers.POST(new NextRequest(req.url, { method: "POST", headers: req.headers, body }))
}
