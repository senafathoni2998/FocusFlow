import type { Metadata } from "next";
import "./globals.css";
import Navigation from "@/components/Navigation";
import { auth } from "@/lib/auth";
import { LanguageProvider } from "@/lib/i18n/client";
import { chosenLanguage, getT } from "@/lib/i18n/server";
import { chosenTheme } from "@/lib/theme";
import Providers from "@/components/Providers";
import ChatWidget from "@/components/chat/ChatWidget";
import ReminderDispatcher from "@/components/reminders/ReminderDispatcher";
import CommandPalette from "@/components/search/CommandPalette";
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
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [session, theme, language] = await Promise.all([auth(), chosenTheme(), chosenLanguage()])

  return (
    <html lang={language} data-theme={theme}>
      <body className="antialiased" suppressHydrationWarning>
        {/* First, so that it has run before anything below asks the server. */}
        <UtcOffset />
        <LanguageProvider language={language}>
          <Providers>
            {session?.user && <Navigation />}
            {/* An open task stands beside the page where there is room for both. */}
            <div className="xl:pr-[var(--panel,0px)]">{children}</div>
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
          </Providers>
        </LanguageProvider>
      </body>
    </html>
  );
}
