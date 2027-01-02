import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { ApiError, notFound } from "@/lib/apiResponse"

/**
 * What a deleted task was, for as long as somebody could want it back.
 *
 * Deleting stays real: the row goes, and no query has to know about rows that are only
 * marked as deleted (see lib/tombstones.ts). Here is a copy of it, and on Undo the rows
 * are made again, under the ids they had.
 */

const DAYS = 30

const WITH_ALL = {
  recurrence: true,
  reminders: true,
  tags: { select: { tagId: true } },
  sessions: { select: { id: true } },
} satisfies Prisma.TaskInclude
type Kept = Prisma.TaskGetPayload<{ include: typeof WITH_ALL }>

/** The task and everything under it, each after the one that it belongs to. */
async function withSteps(userId: string, id: string): Promise<Kept[]> {
  const all = new Map<string, Kept>()
  let level = await prisma.task.findMany({ where: { id, userId }, include: WITH_ALL })
  while (level.length > 0) {
    for (const task of level) all.set(task.id, task)
    const under = await prisma.task.findMany({
      where: { parentTaskId: { in: level.map((t) => t.id) }, userId },
      include: WITH_ALL,
      orderBy: { order: "asc" },
    })
    // Two can be under each other, from when updateTask still let them.
    level = under.filter((task) => !all.has(task.id))
  }
  const tasks = [...all.values()]
  // Then the first of them is no step any more, or none of them could come back before the other.
  if (tasks[0]?.parentTaskId && all.has(tasks[0].parentTaskId)) tasks[0].parentTaskId = null
  return tasks
}

/** Delete a task and keep a copy. Null when there is no such task. */
export async function moveToTrash(userId: string, id: string) {
  const tasks = await withSteps(userId, id)
  if (tasks.length === 0) return null

  const rules = tasks.flatMap((t) => (t.recurrenceId ? [t.recurrenceId] : []))
  try {
    const [kept] = await prisma.$transaction([
      prisma.trash.create({ data: { userId, tasks: tasks as unknown as Prisma.InputJsonValue } }),
      prisma.task.delete({ where: { id } }), // and with it what is under it
      prisma.recurrenceRule.deleteMany({ where: { id: { in: rules } } }),
      prisma.trash.deleteMany({
        where: { userId, deletedAt: { lt: tooOld() } },
      }),
    ])
    return { trashId: kept.id, taskIds: tasks.map((t) => t.id) }
  } catch (error) {
    // Deleted by another request, while this one was looking.
    if ((error as { code?: string }).code === "P2025") return null
    throw error
  }
}

/** Where a task that was deleted before is. A phone asks again when the answer got lost. */
export async function trashIdOf(userId: string, id: string) {
  const kept = await prisma.trash.findFirst({
    where: { userId, deletedAt: { gte: tooOld() }, tasks: { path: ["0", "id"], equals: id } },
    orderBy: { deletedAt: "desc" },
    select: { id: true },
  })
  return kept?.id
}

const tooOld = () => new Date(Date.now() - DAYS * 24 * 60 * 60_000)

/** What can still be restored, the last one first. */
export async function listTrash(userId: string) {
  const kept = await prisma.trash.findMany({
    where: { userId, deletedAt: { gte: tooOld() } },
    orderBy: { deletedAt: "desc" },
    take: 100,
  })
  return kept.map(({ id, deletedAt, tasks }) => {
    const [task, ...steps] = tasks as unknown as Kept[]
    return { id, title: task.title, steps: steps.length, deletedAt }
  })
}

export async function restoreTask(userId: string, trashId: string) {
  const kept = await prisma.trash.findFirst({ where: { id: trashId, userId } })
  if (!kept) throw notFound("This can't be undone any more.")
  const tasks = kept.tasks as unknown as Kept[] // its dates are strings by now, which Prisma takes

  // What it belonged to may have been deleted as well, before it or since.
  const ids = (key: "listId" | "goalId") => tasks.flatMap((t) => (t[key] ? [t[key]] : []))
  const [lists, goals, tags, parent] = await Promise.all([
    prisma.list.findMany({ where: { userId, id: { in: ids("listId") } }, select: { id: true } }),
    prisma.goal.findMany({ where: { userId, id: { in: ids("goalId") } }, select: { id: true } }),
    prisma.tag.findMany({
      where: { userId, id: { in: tasks.flatMap((t) => t.tags.map((tag) => tag.tagId)) } },
      select: { id: true },
    }),
    tasks[0].parentTaskId
      ? prisma.task.findFirst({ where: { userId, id: tasks[0].parentTaskId }, select: { id: true } })
      : true,
  ])
  if (!parent) throw new ApiError(409, "The task that this was a step of is gone.")
  const there = new Set([...lists, ...goals, ...tags].map((row) => row.id))

  const rows = tasks.map(({ recurrence, reminders, tags, sessions, ...task }) => ({ task, recurrence, reminders, tags, sessions }))
  await prisma.$transaction([
    ...rows.flatMap(({ recurrence }) => (recurrence ? [prisma.recurrenceRule.create({ data: recurrence })] : [])),
    ...rows.map(({ task, reminders, tags }) =>
      prisma.task.create({
        data: {
          ...task,
          updatedAt: undefined, // now, or the phone would not hear of it
          listId: task.listId && there.has(task.listId) ? task.listId : null,
          goalId: task.goalId && there.has(task.goalId) ? task.goalId : null,
          reminders: { create: reminders.map(({ taskId: _, ...reminder }) => reminder) },
          tags: { create: tags.filter((tag) => there.has(tag.tagId)) },
        },
      }),
    ),
    ...rows.map(({ task, sessions }) =>
      prisma.focusSession.updateMany({
        where: { id: { in: sessions.map((s) => s.id) }, userId, taskId: null },
        data: { taskId: task.id },
      }),
    ),
    prisma.tombstone.deleteMany({
      where: { userId, entityType: "task", entityId: { in: tasks.map((t) => t.id) } },
    }),
    prisma.trash.delete({ where: { id: trashId } }),
  ])
  return { success: true, taskId: tasks[0].id }
}
