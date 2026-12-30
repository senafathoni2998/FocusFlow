import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { generateInsights } from "@/lib/openai"
import { getGoals } from "@/lib/services/goalService"

export async function GET() {
  const session = await auth()

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    // Fetch recent sessions, tasks, active goals, habits (with recent check-ins),
    // and the user's AI-provider preference so the coach can reason across all
    // pillars using the chosen provider.
    const [sessions, tasks, goals, habits, user] = await Promise.all([
      prisma.focusSession.findMany({
        where: { userId: session.user.id, type: "pomodoro" }, // breaks are not focus
        orderBy: { startTime: "desc" },
        take: 50
      }),
      prisma.task.findMany({
        where: { userId: session.user.id },
        orderBy: { createdAt: "desc" }
      }),
      getGoals(session.user.id), // with the tasks that some of them are counted from
      prisma.habit.findMany({
        where: { userId: session.user.id, archived: false },
        // Match getHabits' window (habits.ts): computeHabitStats walks back up to
        // 366*3 days for the current streak, so a shorter cap would undercount it.
        include: { checkIns: { orderBy: { date: "desc" }, take: 1200 } }
      }),
      prisma.user.findUnique({
        where: { id: session.user.id },
        select: { aiProvider: true }
      })
    ])

    const result = await generateInsights(sessions, tasks, goals, habits, user?.aiProvider ?? null)

    return NextResponse.json(result)
  } catch (error) {
    console.error("AI insights error:", error)
    return NextResponse.json(
      { error: "Failed to generate insights" },
      { status: 500 }
    )
  }
}
