import { auth } from "@/lib/auth"
import { redirect } from "next/navigation"
import { getGoals } from "@/app/actions/goals"
import GoalBoard from "@/components/goals/GoalBoard"
import { titled } from "@/lib/i18n/server"

export const generateMetadata = titled("Goals")

export default async function GoalsPage() {
  const session = await auth()

  if (!session?.user) {
    redirect("/auth/signin")
  }

  const goals = await getGoals()

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-24">
        <GoalBoard goals={goals} />
      </div>
    </main>
  )
}
