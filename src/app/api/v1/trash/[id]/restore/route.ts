import { handleRoute, ok } from "@/lib/apiResponse"
import { requireApiUser } from "@/lib/apiAuth"
import { restoreTask } from "@/lib/services/trashService"

export const runtime = "nodejs"

/** POST /api/v1/trash/:id/restore — take back `DELETE /tasks/:id`, which gave the id. */
export const POST = handleRoute(async (req, ctx) => {
  const userId = await requireApiUser(req)
  const { id } = await ctx.params
  return ok(await restoreTask(userId, id))
})
