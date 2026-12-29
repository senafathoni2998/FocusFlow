import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { getLists } from "@/app/actions/lists"
import UpcomingView from "@/components/upcoming/UpcomingView"
import { localDayKey } from "@/lib/habitStats"
import { getSettings } from "@/lib/services/profileService"
import { doneToday, tasksToPlan } from "@/lib/services/taskService"
import { datesForBrowser, userClock } from "@/lib/userClock"
import { leftToday } from "@/lib/week"
import { titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Upcoming")

export default async function UpcomingPage() {
  const session = await auth()
  if (!session?.user) redirect("/auth/signin")

  const userId = session.user.id
  const clock = await userClock()
  const [tasks, done, { dayMinutes }, lists] = await Promise.all([
    tasksToPlan(userId, clock),
    doneToday(userId, clock),
    getSettings(userId),
    getLists(),
  ])

  return (
    <main className="min-h-screen bg-gray-50 lg:max-xl:pr-[var(--panel,0px)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-24">
        <UpcomingView
          day={localDayKey(clock.now)}
          tasks={tasks.map((task) => ({ ...task, ...datesForBrowser(task) }))}
          lists={lists}
          dayMinutes={dayMinutes}
          leftToday={leftToday(dayMinutes[clock.now.getDay()], clock.now, done)}
        />
      </div>
    </main>
  )
}
