import { NextResponse } from "next/server"
import { snoozeReminder } from "@/app/actions/reminders"

export const runtime = "nodejs"

/** For the button on a notification: a service worker can't call a server action. */
export async function POST(req: Request) {
  const { id, at } = await req.json().catch(() => ({}))
  const res = await snoozeReminder(String(id), String(at))
  return NextResponse.json(res, { status: "error" in res ? 400 : 200 })
}
