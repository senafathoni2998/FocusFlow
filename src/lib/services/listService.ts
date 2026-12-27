import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { notFound, badRequest } from "@/lib/apiResponse"
import { recordTombstone } from "@/lib/tombstones"

/** List CRUD for the mobile API — mirrors `src/app/actions/lists.ts`. */

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  color: z.string().max(30).optional(),
})

const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  color: z.string().max(30).nullable().optional(),
})

export async function getLists(userId: string) {
  return prisma.list.findMany({
    where: { userId },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
  })
}

export async function createList(userId: string, input: unknown) {
  const v = createSchema.parse(input)
  const maxOrder = await prisma.list.aggregate({ where: { userId }, _max: { order: true } })
  return prisma.list.create({
    data: { name: v.name, color: v.color, order: (maxOrder._max.order ?? 0) + 10, userId },
  })
}

export async function updateList(userId: string, id: string, input: unknown) {
  const v = updateSchema.parse(input)
  const existing = await prisma.list.findFirst({ where: { id, userId } })
  if (!existing) throw notFound("List not found")

  const data: Record<string, unknown> = {}
  if (v.name !== undefined) {
    const name = v.name.trim()
    if (!name) throw badRequest("List name is required")
    data.name = name
  }
  if (v.color !== undefined) data.color = v.color

  // Every field is optional, so `{}` validates. Writing it anyway bumped
  // updatedAt for a request that changed nothing — and updatedAt is what the
  // archived views order by, so a no-op PATCH could reshuffle a list.
  if (Object.keys(data).length === 0) return existing

  return prisma.list.update({ where: { id }, data })
}

export async function deleteList(userId: string, id: string) {
  const existing = await prisma.list.findFirst({ where: { id, userId } })
  if (!existing) throw notFound("List not found")
  await prisma.$transaction([
    // Its tasks move to the Inbox. The database would do that by itself (SetNull)
    // but leave their updatedAt alone, and that is what /sync goes by: a phone
    // kept them in a list it no longer showed, and every edit it sent for them
    // was refused with "List not found".
    prisma.task.updateMany({ where: { userId, listId: id }, data: { listId: null } }),
    prisma.list.delete({ where: { id } }),
  ])
  // The tasks are not deleted, so only the list itself gets a tombstone.
  await recordTombstone(userId, "list", id)
  return { success: true }
}

export async function reorderList(userId: string, id: string, newOrder: number) {
  const existing = await prisma.list.findFirst({ where: { id, userId } })
  if (!existing) throw notFound("List not found")
  return prisma.list.update({ where: { id }, data: { order: newOrder } })
}
