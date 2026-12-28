import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { getHabits } from "@/app/actions/habits"
import { getLists } from "@/app/actions/lists"
import TodayView from "@/components/today/TodayView"
import { localDayKey } from "@/lib/habitStats"
import { tasksForToday } from "@/lib/services/taskService"
import { dayForBrowser, timeForBrowser, userClock } from "@/lib/userClock"

export default async function TodayPage() {
  const session = await auth()
  if (!session?.user) redirect("/auth/signin")

  const clock = await userClock()
  const [tasks, lists, habits] = await Promise.all([
    tasksForToday(session.user.id, clock).catch((error) => {
      console.error("Today error:", error)
      return null
    }),
    getLists(),
    getHabits(),
  ])

  return (
    <main className="min-h-screen bg-gray-50 lg:max-xl:pr-[var(--panel,0px)]">
      {/* Room at the end, for the last line to come out from under the chat button. */}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-24">
        {tasks ? (
          <TodayView
            day={localDayKey(clock.now)}
            tasks={tasks.map((task) => ({
              ...task,
              dueDate: dayForBrowser(task.dueDate),
              completedAt: timeForBrowser(task.completedAt, clock),
            }))}
            lists={lists}
            habits={habits}
          />
        ) : (
          // Not an empty page. It would say that nothing is due.
          <p role="alert" className="p-3 bg-danger-50 border border-danger-200 rounded-lg text-sm text-danger-700">
            Couldn&apos;t load your tasks. Reload the page to try again.
          </p>
        )}
      </div>
    </main>
  )
}
