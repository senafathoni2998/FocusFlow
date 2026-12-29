import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiUser } from "@/lib/apiAuth"
import { withIdempotency } from "@/lib/idempotency"
import { reorderTask } from "@/lib/services/taskService"

export const runtime = "nodejs"

/** POST /api/v1/tasks/reorder — set a task's status + order (board drag / manual sort). */
export const POST = handleRoute(async (req) => {
  const userId = await requireApiUser(req)
  const body = await readJson(req)
  // A repeating task rolls forward each time it arrives in Completed, as with
  // /tasks/:id/complete.
  return withIdempotency(req, userId, "tasks/reorder", body, async () =>
    ok({ task: (await reorderTask(userId, body)).task }),
  )
})
