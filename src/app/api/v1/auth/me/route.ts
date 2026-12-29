import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiSession, requireApiUser } from "@/lib/apiAuth"
import { deleteAccount } from "@/lib/services/authService"
import { getMe, updateMe } from "@/lib/services/profileService"

export const runtime = "nodejs"

/** GET /api/v1/auth/me — the authenticated user's profile. */
export const GET = handleRoute(async (req) => {
  const userId = await requireApiUser(req)
  return ok(await getMe(userId))
})

/**
 * PATCH /api/v1/auth/me — `{ name?, focusMin?, shortBreakMin?, longBreakMin?, focusGoalMin? }`,
 * in minutes. A goal of null is no goal.
 */
export const PATCH = handleRoute(async (req) => {
  const userId = await requireApiUser(req)
  return ok(await updateMe(userId, await readJson(req)))
})

/**
 * DELETE /api/v1/auth/me — delete the account and everything it owns.
 * Body: `{ password }`. The bearer token says who; the password says they mean it.
 */
export const DELETE = handleRoute(async (req) => {
  const { userId, since } = await requireApiSession(req)
  const body = await readJson(req)
  return ok(await deleteAccount(userId, body, since))
})
