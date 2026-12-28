import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { unauthorized } from "@/lib/apiResponse"
import { FOCUS_DEFAULTS, FOCUS_FIELDS, FOCUS_MAX, type FocusSettings } from "@/lib/focusSettings"

/** What an account says about its owner, and how they like things. */

/** All that a client may know of an account. */
const ME = { id: true, email: true, name: true, aiProvider: true, createdAt: true, ...FOCUS_FIELDS } as const

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: ME })
  if (!user) throw unauthorized()
  return { user }
}

const minutes = (max: number) => z.number().int().min(1).max(max)

const meSchema = z
  .object({
    name: z.string().trim().max(100),
    focusMin: minutes(FOCUS_MAX.focusMin),
    shortBreakMin: minutes(FOCUS_MAX.shortBreakMin),
    longBreakMin: minutes(FOCUS_MAX.longBreakMin),
    focusGoalMin: minutes(FOCUS_MAX.focusGoalMin).nullable(),
  })
  .partial()

/** Change what a person can set. What was not sent stays. */
export async function updateMe(userId: string, input: unknown) {
  return { user: await prisma.user.update({ where: { id: userId }, data: meSchema.parse(input), select: ME }) }
}

export async function focusSettings(userId: string): Promise<FocusSettings> {
  return (await prisma.user.findUnique({ where: { id: userId }, select: FOCUS_FIELDS })) ?? FOCUS_DEFAULTS
}
