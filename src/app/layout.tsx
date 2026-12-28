import type { Metadata } from "next";
import "./globals.css";
import Navigation from "@/components/Navigation";
import { auth } from "@/lib/auth";
import Providers from "@/components/Providers";
import ChatWidget from "@/components/chat/ChatWidget";
import ReminderDispatcher from "@/components/reminders/ReminderDispatcher";
import CommandPalette from "@/components/search/CommandPalette";
import FocusDock from "@/components/timer/FocusDock";
import UtcOffset from "@/components/UtcOffset";
import TaskPanel from "@/components/tasks/TaskPanel";
import NoteBar from "@/components/ui/NoteBar";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: "FocusFlow - Productivity Dashboard",
  description: "Manage tasks, track focus sessions, and boost productivity",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await auth()

  return (
    <html lang="en">
      <body className="antialiased" suppressHydrationWarning>
        {/* First, so that it has run before anything below asks the server. */}
        <UtcOffset />
        <Providers>
          <Navigation />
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
      </body>
    </html>
  );
}
