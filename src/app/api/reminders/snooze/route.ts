import { NextResponse } from "next/server"
import { snoozeReminder } from "@/app/actions/reminders"
import { readJson, WITHOUT_ACCOUNT } from "@/lib/apiResponse"

export const runtime = "nodejs"

/** For the button on a notification: a service worker can't call a server action. */
export async function POST(req: Request) {
  const { id, at } = (await readJson(req, WITHOUT_ACCOUNT).catch(() => ({}))) as { id?: unknown; at?: unknown }
  const res = await snoozeReminder(String(id), String(at))
  return NextResponse.json(res, { status: "error" in res ? 400 : 200 })
}
