"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { auth } from "@/lib/auth"
import { z } from "zod"
import { ApiError } from "@/lib/apiResponse"
import { MOST_COUNTED } from "@/lib/amounts"
import { satisfiedDayCounts } from "@/lib/habitTotals"
import * as habitService from "@/lib/services/habitService"
import type { CheckIn } from "@/types/habit"

/**
 * Habit CRUD + daily check-ins. Follows the app convention:
 * auth() -> ownership findFirst -> Zod -> mutate -> revalidatePath. Deleting and
 * checking in go through habitService, which also tell the user's other devices.
 */

const habitSchema = z.object({
  name: z.string().min(1).max(100),
  icon: z.string().max(8).optional(),
  color: z.enum(["primary", "success", "warning", "danger"]).optional(),
  frequencyType: z.enum(["daily", "weekly"]).optional(),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  weeklyTarget: z.number().int().min(1).max(7).optional(),
  goalType: z.enum(["achieve", "amount"]).optional(),
  targetAmount: z.number().positive().max(MOST_COUNTED).optional(),
  // An emptied field: the habit has no unit any more.
  unit: z.string().max(20).transform((u) => u.trim() || null).optional(),
})

export async function getHabits() {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return []

  try {
    const habits = await prisma.habit.findMany({
      where: { userId, archived: false },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      // Cover the 3-year current-streak window in habitStats (366*3 days).
      include: { checkIns: { orderBy: { date: "desc" }, take: 1200 } },
    })
    // Attach the exact lifetime count so computeHabitStats does not derive it
    // from the capped slice. Done here rather than at the six call sites, which
    // all take a Habit and would otherwise each need threading.
    const totals = await satisfiedDayCounts(habits)
    return habits.map((h) => ({ ...h, totalCheckInDays: totals.get(h.id) }))
  } catch (error) {
    return []
  }
}

/**
 * Archived habits, for the "Show archived" section.
 *
 * archiveHabit already accepted `archived: false` — unarchiving worked all along
 * — but nothing could LIST an archived habit, so from the UI archiving was a
 * one-way trip and the only way back was knowing the id. Goals already had this
 * (getArchivedGoals); habits did not.
 *
 * Check-ins come along so the restored card can render its streak immediately,
 * matching getHabits.
 */
export async function getArchivedHabits() {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return []

  try {
    return await prisma.habit.findMany({
      where: { userId, archived: true },
      orderBy: [{ updatedAt: "desc" }],
      include: { checkIns: { orderBy: { date: "desc" }, take: 1200 } },
    })
  } catch {
    return []
  }
}

export async function createHabit(data: {
  name: string
  icon?: string
  color?: string
  frequencyType?: string
  weekdays?: number[]
  weeklyTarget?: number
  goalType?: string
  targetAmount?: number
  unit?: string
}) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    const v = habitSchema.parse(data)
    const maxOrder = await prisma.habit.aggregate({
      where: { userId: session.user.id },
      _max: { order: true },
    })

    const habit = await prisma.habit.create({
      data: {
        name: v.name,
        icon: v.icon || "✅",
        color: v.color || "primary",
        frequencyType: v.frequencyType || "daily",
        weekdays: v.weekdays ?? [],
        weeklyTarget: v.weeklyTarget ?? 1,
        goalType: v.goalType || "achieve",
        targetAmount: v.targetAmount ?? 1,
        unit: v.unit,
        order: (maxOrder._max.order ?? 0) + 10,
        userId: session.user.id,
      },
    })

    revalidatePath("/today")
    revalidatePath("/habits")
    revalidatePath("/dashboard")
    return { success: true, habit }
  } catch (error) {
    if (error instanceof z.ZodError) return { error: "Invalid input", details: error.errors }
    return { error: "Failed to create habit" }
  }
}

export async function updateHabit(id: string, data: Record<string, unknown>) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    const existing = await prisma.habit.findFirst({ where: { id, userId: session.user.id } })
    if (!existing) return { error: "Habit not found" }

    const v = habitSchema.partial().parse(data)
    const habit = await prisma.habit.update({ where: { id }, data: v })

    revalidatePath("/today")
    revalidatePath("/habits")
    revalidatePath("/dashboard")
    return { success: true, habit }
  } catch (error) {
    if (error instanceof z.ZodError) return { error: "Invalid input", details: error.errors }
    return { error: "Failed to update habit" }
  }
}

export async function archiveHabit(id: string, archived: boolean) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    const existing = await prisma.habit.findFirst({ where: { id, userId: session.user.id } })
    if (!existing) return { error: "Habit not found" }

    await prisma.habit.update({ where: { id }, data: { archived } })
    revalidatePath("/today")
    revalidatePath("/habits")
    revalidatePath("/dashboard")
    return { success: true }
  } catch (error) {
    return { error: "Failed to archive habit" }
  }
}

export async function deleteHabit(id: string) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    await habitService.deleteHabit(session.user.id, id)
    revalidatePath("/today")
    revalidatePath("/habits")
    revalidatePath("/dashboard")
    return { success: true }
  } catch (error) {
    return { error: error instanceof ApiError ? error.message : "Failed to delete habit" }
  }
}

/** Count something for a habit; see habitService.logCheckIn. `date` is the day it is for the user, yyyy-mm-dd. */
export async function checkInHabit(data: { habitId: string; date?: string } & CheckIn) {
  const session = await auth()
  if (!session?.user?.id) return { error: "Unauthorized" }

  try {
    const { habitId, ...by } = data
    await habitService.logCheckIn(session.user.id, z.string().min(1).parse(habitId), by)

    revalidatePath("/today")
    revalidatePath("/habits")
    revalidatePath("/dashboard")
    return { success: true }
  } catch (error) {
    if (error instanceof z.ZodError) return { error: "Invalid input", details: error.errors }
    return { error: error instanceof ApiError ? error.message : "Failed to check in" }
  }
}
