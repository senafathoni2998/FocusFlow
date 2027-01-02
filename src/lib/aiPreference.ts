import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

/**
 * The caller's stored provider preference (null = fall back to env/default).
 *
 * Not in actions/settings.ts, where the routes of the AI took it from. To Next.js a route that
 * takes anything from a file of server actions owns all of them, and what a page has no part
 * in goes to the first owner there is. A form that saves by itself may send its last change
 * when the next page is there already, and that went to /api/ai/quick-add, and was lost.
 */
export async function getUserAIProviderPref(): Promise<string | null> {
  const session = await auth()
  const userId = session?.user?.id
  if (!userId) return null

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { aiProvider: true },
    })
    return user?.aiProvider ?? null
  } catch {
    return null
  }
}
