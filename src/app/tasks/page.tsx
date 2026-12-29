import { Suspense } from "react"
import { auth } from "@/lib/auth"
import { redirect } from "next/navigation"
import { getTasks } from "@/app/actions/tasks"
import { getLists } from "@/app/actions/lists"
import { getTags } from "@/app/actions/tags"
import { getGoalOptions } from "@/app/actions/goals"
import { getSavedFilters } from "@/app/actions/savedFilters"
import { localDayKey } from "@/lib/habitStats"
import { datesForBrowser, userClock } from "@/lib/userClock"
import TasksWorkspace from "@/components/tasks/TasksWorkspace"
import { getT, titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Tasks")

export default async function TasksPage() {
  const session = await auth()

  if (!session?.user) {
    redirect("/auth/signin")
  }

  const t = await getT()
  const [clock, tasks, lists, allTags, goals, savedFilters] = await Promise.all([
    userClock(),
    getTasks(),
    getLists(),
    getTags(),
    getGoalOptions(),
    getSavedFilters(),
  ])

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-24 sm:pt-8">
        <Suspense fallback={<div className="text-gray-500">{t("Loading tasks…")}</div>}>
          <TasksWorkspace
            tasks={tasks.map((task) => ({ ...task, ...datesForBrowser(task) }))}
            lists={lists}
            allTags={allTags}
            goals={goals}
            savedFilters={savedFilters}
            serverDay={localDayKey(clock.now)}
          />
        </Suspense>
      </div>
    </main>
  )
}
