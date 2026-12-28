import { appOrigin } from "@/lib/appOrigin"
import { calendarOf } from "@/lib/services/calendarService"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * GET /api/calendar/<token>.ics. No session: calendar apps have none, and the token in
 * the address is what lets them in.
 */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  const calendar = file.endsWith(".ics") ? await calendarOf(file.slice(0, -4), appOrigin(req.headers)) : null
  if (calendar === null) return new Response("", { status: 404 })
  return new Response(calendar, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900" },
  })
}
