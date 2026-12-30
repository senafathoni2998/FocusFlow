import { auth } from "@/lib/auth"
import { redirect } from "next/navigation"
import PomodoroTimer from "@/components/timer/PomodoroTimer"
import FocusGoal from "@/components/timer/FocusGoal"
import FocusStreak from "@/components/dashboard/FocusStreak"
import { getSettings } from "@/lib/services/profileService"
import { focusToday } from "@/lib/services/sessionService"
import { userClock } from "@/lib/userClock"
import { titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Focus timer")

export default async function TimerPage() {
  const session = await auth()

  if (!session?.user) {
    redirect("/auth/signin")
  }

  const userId = session.user.id
  const [settings, done] = await Promise.all([getSettings(userId), userClock().then((clock) => focusToday(userId, clock))])

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-24">
        <div className="mb-4 flex flex-wrap items-center justify-center gap-x-8 gap-y-3">
          <FocusStreak variant="compact" />
          <FocusGoal done={done} goal={settings.focusGoalMin} />
        </div>
        <PomodoroTimer userId={userId} settings={settings} />
      </div>
    </main>
  )
}
