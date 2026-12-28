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
          {children}
          {session?.user && <FocusDock userId={session.user.id} />}
          {session?.user && <ChatWidget />}
          {session?.user && <ReminderDispatcher />}
          {session?.user && <CommandPalette />}
        </Providers>
      </body>
    </html>
  );
}
