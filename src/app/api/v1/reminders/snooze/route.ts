import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiUser } from "@/lib/apiAuth"
import { snoozeReminder } from "@/lib/services/reminderService"

export const runtime = "nodejs"

/** POST /api/v1/reminders/snooze — `{ id, at }`: have it ring again then, an ISO instant. */
export const POST = handleRoute(async (req) => {
  const userId = await requireApiUser(req)
  return ok(await snoozeReminder(userId, await readJson(req)))
})
