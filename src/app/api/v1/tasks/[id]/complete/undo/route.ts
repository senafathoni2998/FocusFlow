import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiUser } from "@/lib/apiAuth"
import { getTaskById, undoCompleteTask } from "@/lib/services/taskService"

export const runtime = "nodejs"

/**
 * POST /api/v1/tasks/:id/complete/undo — take back that a REPEATING task was finished,
 * with the `before` that finishing it answered. 409 once anything else has happened to
 * it. Any other task is reopened with PATCH.
 */
export const POST = handleRoute(async (req, ctx) => {
  const userId = await requireApiUser(req)
  const { id } = await ctx.params
  await undoCompleteTask(userId, id, await readJson(req))
  return ok({ task: await getTaskById(userId, id) })
})
