"use client"

import { useState } from "react"
import { getProviders, signIn, useSession } from "next-auth/react"
import { useSearchParams } from "next/navigation"
import { useEffect } from "react"
import { UNREACHABLE } from "@/lib/answered"
import { HOME } from "@/lib/home"
import { useT } from "@/lib/i18n/client"

export default function SignInForm({ canSignUp }: { canSignUp: boolean }) {
  const t = useT()
  const registered = useSearchParams().get("registered") === "true"
  const { data: session, status } = useSession()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  const [entered, setEntered] = useState(false)

  // Signed in, here or in another tab. By loading the page: the chat, the search and
  // the reminders are in the layout, which moving within the app leaves as it was.
  const signedIn = entered || !!session?.user
  useEffect(() => {
    if (signedIn) window.location.replace(HOME)
  }, [signedIn])

  // Show loading while checking session, and until the dashboard is there
  if (status === "loading" || signedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-gray-600">{t("Loading...")}</div>
      </div>
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setLoading(true)

    try {
      // signIn() asks for these too, and without them leaves for an error page that
      // is on the same server.
      if (!(await getProviders())) {
        setError(UNREACHABLE)
        return
      }
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false
      })

      if (result?.error) {
        setError("Invalid email or password")
      } else {
        setEntered(true)
      }
    } catch (error) {
      setError("An error occurred. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full">
        <div className="bg-white rounded-lg shadow-md p-8">
          <h1 className="text-3xl font-bold text-center text-gray-900 mb-2">
            {t("Welcome Back")}
          </h1>
          <p className="text-center text-gray-600 mb-8">
            {t("Sign in to your FocusFlow account")}
          </p>

          <form onSubmit={handleSubmit} className="space-y-6">
            {registered && !error && (
              <div
                role="status"
                className="bg-success-50 border border-success-200 text-success-700 px-4 py-3 rounded-lg"
              >
                {t("Your account is ready. Sign in to start.")}
              </div>
            )}

            {error && (
              <div className="bg-danger-50 border border-danger-200 text-danger-700 px-4 py-3 rounded-lg">
                {t.said(error)}
              </div>
            )}

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-2">
                {t("Email")}
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700 placeholder:text-gray-400"
                placeholder={t("you@example.com")}
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-2">
                {t("Password")}
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent outline-none transition text-gray-700 placeholder:text-gray-400"
                placeholder="••••••••"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-primary-600 text-white py-3 rounded-lg hover:bg-primary-700 focus:ring-4 focus:ring-primary-200 disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
            >
              {t(loading ? "Signing in..." : "Sign In")}
            </button>
          </form>

          <details className="mt-6 text-center text-sm text-gray-600">
            <summary className="cursor-pointer text-primary-600 hover:text-primary-700 font-medium">
              {t("Forgot your password?")}
            </summary>
            <p className="mt-2">
              {t("Whoever runs this server can give you a new one. It takes one command, which is in docs/DEPLOY.md.")}
            </p>
          </details>

          {canSignUp && (
            <p className="mt-6 text-center text-sm text-gray-600">
              {t("Don't have an account?")}{" "}
              <a href="/auth/signup" className="text-primary-600 hover:text-primary-700 font-medium">
                {t("Sign up")}
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
