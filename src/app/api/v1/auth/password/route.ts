import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiSession } from "@/lib/apiAuth"
import { signOutElsewhere } from "@/lib/services/authService"

export const runtime = "nodejs"

/**
 * POST /api/v1/auth/password — `{ password, newPassword? }`. Signs out every device, and
 * answers as signing in does, with new tokens for this one.
 */
export const POST = handleRoute(async (req) => {
  const { userId, since } = await requireApiSession(req)
  return ok(await signOutElsewhere(userId, await readJson(req), since))
})
