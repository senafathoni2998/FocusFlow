"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { auth } from "@/lib/auth"
import { ApiError } from "@/lib/apiResponse"
import * as tagService from "@/lib/services/tagService"

/**
 * Tags are user-owned labels attached to tasks many-to-many via TaskTag. Tags
 * are created implicitly when typed into a task's tag input (connectOrCreate in
 * createTask/updateTask); these actions cover reading them for the filter UI and
 * deleting one globally, through tagService so the user's other devices hear of it.
 */

export async function getTags() {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return []

  try {
    return await prisma.tag.findMany({
      where: { userId },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    })
  } catch (error) {
    return []
  }
}

export async function updateTag(id: string, data: { name?: string; color?: string | null }) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    await tagService.updateTag(session.user.id, id, data)
    revalidatePath("/today")
    revalidatePath("/tasks")
    return { success: true }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to update tag" }
  }
}

export async function deleteTag(id: string) {
  const session = await auth()

  if (!session?.user?.id) {
    return { error: "Unauthorized" }
  }

  try {
    await tagService.deleteTag(session.user.id, id)

    revalidatePath("/today")
    revalidatePath("/tasks")

    return { success: true }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to delete tag" }
  }
}
