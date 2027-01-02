import { DEMO_MS, isDemo } from "@/lib/demo"
import { prisma } from "@/lib/prisma"

/**
 * The account of somebody who signed in at `at` (epoch ms), or null when that is over: it
 * was deleted, or every device was signed out after that (signOutElsewhere), or it was a demo.
 */
export async function isSignedIn(userId: string, at: number) {
  if (isDemo() && Date.now() >= at + DEMO_MS) return null
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, sessionsFrom: true },
  })
  return user && at >= (user.sessionsFrom?.getTime() ?? 0) ? user : null
}
