import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiUser } from "@/lib/apiAuth"
import { signOutElsewhere } from "@/lib/services/authService"

export const runtime = "nodejs"

/**
 * POST /api/v1/auth/password — `{ password, newPassword? }`. Signs out every device, and
 * answers as signing in does, with new tokens for this one.
 */
export const POST = handleRoute(async (req) => {
  const userId = await requireApiUser(req)
  return ok(await signOutElsewhere(userId, await readJson(req)))
})
