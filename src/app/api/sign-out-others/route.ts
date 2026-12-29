import type { Session } from "next-auth"
import { z } from "zod"
import { auth, unstable_update } from "@/lib/auth"
import { ApiError, fail, ok, readJson } from "@/lib/apiResponse"
import { signOutElsewhere } from "@/lib/services/authService"

export const runtime = "nodejs"

/**
 * POST /api/sign-out-others: `{ password, newPassword?, keep? }`. Signs out every device,
 * with another password from now on if one is given, and lets this browser go on with a
 * new cookie. The one it had is over too: somebody may have copied it.
 *
 * Not an action. When one of those sets a cookie the page is drawn again in its answer,
 * and that still goes by the cookie that came with the request.
 */
export async function POST(req: Request) {
  const session = await auth()
  if (!session?.user?.id) return fail("Unauthorized", 401)

  try {
    const { accessToken } = await signOutElsewhere(session.user.id, await readJson(req), session.signedInAt)
    await unstable_update({ renewed: accessToken } as Partial<Session>)
    return ok({ success: true })
  } catch (error) {
    if (error instanceof ApiError) return fail(error.message, error.status)
    if (error instanceof z.ZodError) return fail("A password has at least 6 characters.")
    console.error("[sign-out-others] Failed:", error)
    return fail("Could not change that. Try again.", 500)
  }
}
