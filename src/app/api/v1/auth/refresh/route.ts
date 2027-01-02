import { handleRoute, ok, readJson, WITHOUT_ACCOUNT } from "@/lib/apiResponse"
import { refreshTokens } from "@/lib/services/authService"

export const runtime = "nodejs"

/** POST /api/v1/auth/refresh — exchange a refresh token for a fresh token pair. */
export const POST = handleRoute(async (req) => {
  const body = await readJson(req, WITHOUT_ACCOUNT)
  return ok(await refreshTokens(body))
})
