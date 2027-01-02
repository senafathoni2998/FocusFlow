import { auth } from "@/lib/auth"
import { isDemo } from "@/lib/demo"
import { HOME } from "@/lib/home"
import { isSignupOpen } from "@/lib/signupPolicy"
import { redirect } from "next/navigation"
import { getT } from "@/lib/i18n/server"
import StartDemo from "@/components/demo/StartDemo"
import Mark from "@/components/ui/Mark"

export default async function Home() {
  const session = await auth()

  // Nothing to say to who is signed in already
  if (session?.user) {
    redirect(HOME)
  }
  const t = await getT()

  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-6">
      <div className="w-full max-w-xl text-center">
        <Mark className="mx-auto mb-6 h-20 w-20" />
        <h1 className="text-4xl sm:text-5xl font-bold mb-4 text-gray-900">
          FocusFlow
        </h1>
        <p className="text-xl text-gray-600 mb-10 text-balance">
          {t("Your productivity companion for task management and focused work")}
        </p>
        {isDemo() ? (
          <StartDemo />
        ) : (
          <div className="flex gap-4 justify-center">
            <a
              href="/auth/signin"
              className="px-6 py-3 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
            >
              {t("Sign In")}
            </a>
            {isSignupOpen() && (
              <a
                href="/auth/signup"
                className="px-6 py-3 border border-primary-600 text-primary-600 rounded-lg hover:bg-primary-50 transition-colors"
              >
                {t("Sign Up")}
              </a>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
