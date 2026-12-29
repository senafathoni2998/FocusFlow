import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { unauthorized } from "@/lib/apiResponse"
import { DEFAULTS, FOCUS_MAX, type UserSettings } from "@/lib/userSettings"

/** What an account says about its owner, and how they like things. */

export const SETTINGS = {
  focusMin: true,
  shortBreakMin: true,
  longBreakMin: true,
  focusGoalMin: true,
  dayMinutes: true,
} as const

/** All that a client may know of an account. */
const ME = { id: true, email: true, name: true, aiProvider: true, createdAt: true, ...SETTINGS } as const

/** The database has no days for whoever never set them. */
const withDays = <T extends { dayMinutes: number[] }>(user: T): T =>
  user.dayMinutes?.length === 7 ? user : { ...user, dayMinutes: DEFAULTS.dayMinutes }

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: ME })
  if (!user) throw unauthorized()
  return { user: withDays(user) }
}

const minutes = (max: number) => z.number().int().min(1).max(max)

const meSchema = z
  .object({
    name: z.string().trim().max(100),
    focusMin: minutes(FOCUS_MAX.focusMin),
    shortBreakMin: minutes(FOCUS_MAX.shortBreakMin),
    longBreakMin: minutes(FOCUS_MAX.longBreakMin),
    focusGoalMin: minutes(FOCUS_MAX.focusGoalMin).nullable(),
    dayMinutes: z.array(z.number().int().min(0).max(24 * 60)).length(7),
  })
  .partial()

/** Change what a person can set. What was not sent stays. */
export async function updateMe(userId: string, input: unknown) {
  return { user: withDays(await prisma.user.update({ where: { id: userId }, data: meSchema.parse(input), select: ME })) }
}

export async function getSettings(userId: string): Promise<UserSettings> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: SETTINGS })
  return user ? withDays(user) : DEFAULTS
}
