import { auth } from "@/lib/auth"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getAISettings } from "@/app/actions/settings"
import AccountCard from "@/components/settings/AccountCard"
import AISettingsForm from "@/components/settings/AISettingsForm"
import AppearanceCard from "@/components/settings/AppearanceCard"
import CalendarCard from "@/components/settings/CalendarCard"
import DataExportCard from "@/components/settings/DataExportCard"
import DeleteAccountCard from "@/components/settings/DeleteAccountCard"
import DeletedTasksCard from "@/components/settings/DeletedTasksCard"
import ImportCard from "@/components/settings/ImportCard"
import PushNotificationsCard from "@/components/settings/PushNotificationsCard"
import FocusSettingsForm from "@/components/timer/FocusSettingsForm"
import Card from "@/components/ui/Card"
import { appOrigin } from "@/lib/appOrigin"
import { isDemo } from "@/lib/demo"
import { localDayKey } from "@/lib/habitStats"
import { getCalendarLink } from "@/lib/services/calendarService"
import { getMe } from "@/lib/services/profileService"
import { listTrash } from "@/lib/services/trashService"
import { getT, titled, toldLanguage } from "@/lib/i18n/server"
import { chosenTheme } from "@/lib/theme"
import { userClock } from "@/lib/userClock"

export const generateMetadata = titled("Settings")

export default async function SettingsPage() {
  const session = await auth()

  if (!session?.user) {
    redirect("/auth/signin")
  }

  const clock = await userClock()
  const t = await getT()
  const demo = isDemo() // has no password, and what it leaves out would not work
  const [theme, language, settings, { user }, deleted, calendarLink] = await Promise.all([
    chosenTheme(),
    toldLanguage(),
    getAISettings(),
    getMe(session.user.id),
    listTrash(session.user.id),
    headers().then((h) => getCalendarLink(session.user.id, appOrigin(h))),
  ])

  return (
    <main className="min-h-screen bg-gray-50">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-24">
        <h1 className="text-2xl font-bold text-gray-900">{t("Settings")}</h1>
        {!demo && <AccountCard name={user.name ?? ""} email={user.email} />}
        <AppearanceCard theme={theme} language={language} />
        <Card className="mt-6 p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">{t("Focus timer")}</h2>
          <FocusSettingsForm settings={user} />
        </Card>
        <PushNotificationsCard />
        {!demo && <CalendarCard key={calendarLink} link={calendarLink} />}
        {!demo && <AISettingsForm settings={settings} />}
        <DeletedTasksCard
          tasks={deleted.map(({ deletedAt, ...task }) => ({ ...task, day: localDayKey(clock.at(deletedAt)) }))}
        />
        <DataExportCard />
        {!demo && <ImportCard />}
        {!demo && <DeleteAccountCard email={session.user.email} />}
      </div>
    </main>
  )
}
