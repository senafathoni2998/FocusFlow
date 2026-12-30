import { auth } from "@/lib/auth"
import { redirect } from "next/navigation"
import StatsCards from "@/components/dashboard/StatsCards"
import Charts from "@/components/dashboard/Charts"
import AIInsights from "@/components/dashboard/AIInsights"
import DecideCard from "@/components/dashboard/DecideCard"
import WeeklyReview from "@/components/dashboard/WeeklyReview"
import FocusStreak from "@/components/dashboard/FocusStreak"
import GoalsWidget from "@/components/dashboard/GoalsWidget"
import HabitsWidget from "@/components/dashboard/HabitsWidget"
import { getGoals } from "@/app/actions/goals"
import { getHabits } from "@/app/actions/habits"
import { localDayKey } from "@/lib/habitStats"
import { getAnalytics } from "@/lib/services/analyticsService"
import { undecided } from "@/lib/services/reviewService"
import { userClock } from "@/lib/userClock"
import { getT, titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Dashboard")

export default async function DashboardPage() {
  const session = await auth()

  if (!session?.user) {
    redirect("/auth/signin")
  }

  const clock = await userClock()
  const t = await getT()
  const [analytics, goals, habits, toDecide] = await Promise.all([
    getAnalytics(session.user.id, 30).catch((error) => {
      console.error("Analytics error:", error)
      return null
    }),
    getGoals(),
    getHabits(),
    undecided(session.user.id, clock),
  ])

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-24">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900">
            {t("Welcome back, {name}!", { name: session.user.name || session.user.email || "" })}
          </h1>
          <p className="text-gray-600 mt-1">
            {t("Here's your productivity overview")}
          </p>
        </div>

        {analytics ? (
          <>
            <StatsCards taskStats={analytics.taskStats} sessionStats={analytics.sessionStats} />

            <div className="mt-6">
              <FocusStreak starts={analytics.focusSessionStarts} />
            </div>
          </>
        ) : (
          // Not zeros. They would say that nothing was ever done.
          <p role="alert" className="p-3 bg-danger-50 border border-danger-200 rounded-lg text-sm text-danger-700">
            {t("Couldn't load your figures. Reload the page to try again.")}
          </p>
        )}

        <div className="mt-6">
          <DecideCard tasks={toDecide} today={localDayKey(clock.now)} />
        </div>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            {analytics && (
              <Charts
                dailyData={analytics.dailyData}
                taskStats={analytics.taskStats}
                sessionStats={analytics.sessionStats}
              />
            )}
          </div>

          <div className="lg:col-span-1 space-y-6">
            <AIInsights />
            <WeeklyReview />
            <GoalsWidget goals={goals} />
            <HabitsWidget habits={habits} />
          </div>
        </div>
      </div>
    </main>
  )
}
