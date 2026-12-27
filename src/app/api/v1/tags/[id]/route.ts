import { handleRoute, ok, readJson } from "@/lib/apiResponse"
import { requireApiUser } from "@/lib/apiAuth"
import { updateTag, deleteTag } from "@/lib/services/tagService"

export const runtime = "nodejs"

/** PATCH /api/v1/tags/:id — rename / recolor a tag. */
export const PATCH = handleRoute(async (req, ctx) => {
  const userId = await requireApiUser(req)
  const { id } = await ctx.params
  const body = await readJson(req)
  return ok({ tag: await updateTag(userId, id, body) })
})

/** DELETE /api/v1/tags/:id — delete a tag (removes it from all tasks). */
export const DELETE = handleRoute(async (req, ctx) => {
  const userId = await requireApiUser(req)
  const { id } = await ctx.params
  // The app does not reload its tasks after this. Given a new version, it would
  // send the old one with its next edit of such a task and be refused.
  return ok(await deleteTag(userId, id, { touchTasks: false }))
})
