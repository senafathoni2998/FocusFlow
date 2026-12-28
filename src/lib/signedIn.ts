import { prisma } from "@/lib/prisma"

/**
 * The account of somebody who signed in at `at` (epoch ms), or null when that is over: it
 * was deleted, or another device signed out all the others after that (signOutElsewhere).
 */
export async function isSignedIn(userId: string, at: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, sessionsFrom: true, sessionKept: true },
  })
  if (!user?.sessionsFrom) return user
  return at >= user.sessionsFrom.getTime() || at === user.sessionKept?.getTime() ? user : null
}
