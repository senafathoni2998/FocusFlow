import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { getAnalytics } from "@/lib/services/analyticsService"

export async function GET(request: Request) {
  const session = await auth()

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const url = new URL(request.url)
    const days = Math.min(Math.max(parseInt(url.searchParams.get("days") ?? "") || 30, 1), 366)

    return NextResponse.json(await getAnalytics(session.user.id, days))
  } catch (error) {
    console.error("Analytics error:", error)
    return NextResponse.json(
      { error: "Failed to fetch analytics" },
      { status: 500 }
    )
  }
}
