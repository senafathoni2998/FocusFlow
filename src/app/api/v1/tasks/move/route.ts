import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiUser } from "@/lib/apiAuth"
import { moveTasks, tasksByIds } from "@/lib/services/taskService"

export const runtime = "nodejs"

/**
 * POST /api/v1/tasks/move — put tasks on another day: `{ moves: [{ id, to }] }`, `to` as
 * yyyy-MM-dd or null for no date. Of a series only that one moves, where a PATCH of
 * `dueDate` moves them all. Sent twice it does the same.
 */
export const POST = handleRoute(async (req) => {
  const userId = await requireApiUser(req)
  const { moves } = (await readJson(req)) as { moves: { id: string }[] }
  await moveTasks(userId, moves)
  return ok({ tasks: await tasksByIds(userId, moves.map((move) => move.id)) })
})
