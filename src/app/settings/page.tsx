import { auth } from "@/lib/auth"
import { redirect } from "next/navigation"
import { getAISettings } from "@/app/actions/settings"
import AISettingsForm from "@/components/settings/AISettingsForm"
import DataExportCard from "@/components/settings/DataExportCard"
import DeleteAccountCard from "@/components/settings/DeleteAccountCard"
import PushNotificationsCard from "@/components/settings/PushNotificationsCard"
import FocusSettingsForm from "@/components/timer/FocusSettingsForm"
import Card from "@/components/ui/Card"
import { focusSettings } from "@/lib/services/profileService"

export default async function SettingsPage() {
  const session = await auth()

  if (!session?.user) {
    redirect("/auth/signin")
  }

  const [settings, focus] = await Promise.all([getAISettings(), focusSettings(session.user.id)])

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-2xl font-bold text-gray-900 mb-6">Settings</h1>
        <AISettingsForm settings={settings} />
        <Card className="mt-6 p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Focus timer</h2>
          <FocusSettingsForm settings={focus} />
        </Card>
        <PushNotificationsCard />
        <DataExportCard />
        <DeleteAccountCard email={session.user.email} />
      </div>
    </main>
  )
}
