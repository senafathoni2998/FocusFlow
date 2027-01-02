import type { Metadata } from "next";
import "./globals.css";
import Navigation from "@/components/Navigation";
import { auth } from "@/lib/auth";
import { demoEnds, isDemo } from "@/lib/demo";
import { DemoProvider } from "@/lib/demo/client";
import { userClock } from "@/lib/userClock";
import { format } from "date-fns";
import { LanguageProvider } from "@/lib/i18n/client";
import { chosenLanguage, getT } from "@/lib/i18n/server";
import { chosenTheme } from "@/lib/theme";
import Providers from "@/components/Providers";
import ChatWidget from "@/components/chat/ChatWidget";
import ReminderDispatcher from "@/components/reminders/ReminderDispatcher";
import CommandPalette from "@/components/search/CommandPalette";
import DemoBar from "@/components/demo/DemoBar";
import FocusDock from "@/components/timer/FocusDock";
import UtcOffset from "@/components/UtcOffset";
import TaskPanel from "@/components/tasks/TaskPanel";
import NoteBar from "@/components/ui/NoteBar";
import { Suspense } from "react";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return {
    title: { template: "%s · FocusFlow", default: "FocusFlow" },
    description: t("Manage tasks, track focus sessions, and boost productivity"),
    ...(isDemo() && { robots: { index: false } }),
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [session, theme, language, clock] = await Promise.all([auth(), chosenTheme(), chosenLanguage(), userClock()])
  const ends = demoEnds(session)

  return (
    <html lang={language} data-theme={theme}>
      <body className="antialiased" suppressHydrationWarning>
        {/* First, so that it has run before anything below asks the server. */}
        <UtcOffset />
        <LanguageProvider language={language}>
          <Providers>
            <DemoProvider on={!!ends}>
              {session?.user && <Navigation />}
              {/* An open task stands beside the page where there is room for both. */}
              <div className="xl:pr-[var(--panel,0px)]">
                {ends && <DemoBar at={format(clock.at(new Date(ends)), language === "id" ? "HH.mm" : "h:mm a")} left={ends - Date.now()} />}
                {children}
              </div>
              {session?.user && <FocusDock userId={session.user.id} />}
              {session?.user && <ChatWidget />}
              {session?.user && <ReminderDispatcher />}
              {session?.user && <CommandPalette />}
              {session?.user && (
                <Suspense>
                  <TaskPanel />
                </Suspense>
              )}
              <NoteBar />
            </DemoProvider>
          </Providers>
        </LanguageProvider>
      </body>
    </html>
  );
}
