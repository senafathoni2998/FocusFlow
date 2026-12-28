"use client"

import { usePathname } from "next/navigation"
import { useState, useEffect, useRef, startTransition, useCallback } from "react"
import { signOut, useSession } from "next-auth/react"
import { UNREACHABLE } from "@/lib/answered"
import { HOME } from "@/lib/home"
import { useRouter } from "next/navigation"

export default function Navigation() {
  const pathname = usePathname()
  const router = useRouter()
  const { data: session, status } = useSession()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [previousPathname, setPreviousPathname] = useState("")
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Detect navigation changes
  useEffect(() => {
    if (previousPathname && previousPathname !== pathname) {
      setIsLoading(false)
    }
    setPreviousPathname(pathname)
  }, [pathname, previousPathname])

  // Custom navigation handler with loading state
  const navigate = useCallback((href: string) => {
    // Navigating to the route you are already on never changes `pathname`, so the
    // effect above — the only fast dismissal path — never fires and the full-screen
    // overlay swallowed every click for the whole 5s fallback. Clicking "Tasks"
    // while on /tasks, or the logo while on the page it leads to, hit this every time.
    if (href === pathname) return

    setIsLoading(true)
    startTransition(() => {
      router.push(href)
    })
    // Hide loading after a timeout (fallback). Cleared on unmount and superseded
    // by any later navigation so overlapping clicks can't strand the overlay.
    if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current)
    loadingTimerRef.current = setTimeout(() => setIsLoading(false), 1500)
  }, [router, pathname])

  useEffect(() => {
    return () => {
      if (loadingTimerRef.current) clearTimeout(loadingTimerRef.current)
    }
  }, [])

  // Prevent hydration mismatch
  useEffect(() => {
    setMounted(true)
  }, [])

  // Don't render anything until mounted
  if (!mounted || status === "loading") {
    return null
  }

  // Don't render if not authenticated
  if (status !== "authenticated" || !session?.user) {
    return null
  }

  const navLinks = [
    { href: HOME, label: "Today", icon: "⭐" },
    { href: "/upcoming", label: "Upcoming", icon: "🗓️" },
    { href: "/dashboard", label: "Dashboard", icon: "📊" },
    { href: "/tasks", label: "Tasks", icon: "📋" },
    { href: "/habits", label: "Habits", icon: "🔁" },
    { href: "/goals", label: "Goals", icon: "🎯" },
    { href: "/timer", label: "Timer", icon: "⏱️" },
    { href: "/settings", label: "Settings", icon: "⚙️" }
  ]

  const isActive = (href: string) => pathname === href

  const handleSignOut = () =>
    signOut({ callbackUrl: "/auth/signin" }).catch(() => alert(UNREACHABLE))

  return (
    <nav className="bg-white border-b border-gray-200 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16">
          {/* Logo */}
          <div className="flex items-center">
            <button onClick={() => navigate(HOME)} className="flex items-center gap-2">
              <span className="text-2xl">🎯</span>
              <span className="text-xl font-bold text-primary-600">FocusFlow</span>
            </button>
          </div>

          {/* Desktop Navigation */}
          <div className="hidden lg:flex items-center space-x-1">
            {navLinks.map((link) => (
              <button
                key={link.href}
                onClick={() => navigate(link.href)}
                className={`px-3 py-2 rounded-lg transition flex items-center gap-2 ${
                  isActive(link.href)
                    ? "bg-primary-50 text-primary-700 font-medium"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                {/* There is no room for all of them before that. */}
                <span className="hidden xl:inline">{link.icon}</span>
                <span>{link.label}</span>
              </button>
            ))}

            <div className="ml-4 pl-4 border-l border-gray-200">
              <button
                onClick={handleSignOut}
                className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition"
              >
                Sign Out
              </button>
            </div>
          </div>

          {/* Mobile menu button */}
          <div className="lg:hidden flex items-center">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Menu"
              aria-expanded={mobileMenuOpen}
              className="text-gray-700 hover:bg-gray-100 p-2 rounded-lg"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-gray-200 bg-white">
          <div className="px-4 py-3 space-y-1">
            {navLinks.map((link) => (
              <button
                key={link.href}
                onClick={() => {
                  navigate(link.href)
                  setMobileMenuOpen(false)
                }}
                className={`w-full text-left px-4 py-2 rounded-lg transition flex items-center gap-2 ${
                  isActive(link.href)
                    ? "bg-primary-50 text-primary-700 font-medium"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                <span>{link.icon}</span>
                <span>{link.label}</span>
              </button>
            ))}
            <div className="pt-2 border-t border-gray-200">
              <button
                onClick={() => {
                  handleSignOut()
                  setMobileMenuOpen(false)
                }}
                className="w-full text-left px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading Overlay */}
      {isLoading && (
        <div className="fixed inset-0 bg-white/80 backdrop-blur-sm z-50 flex items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin"></div>
            <p className="text-gray-600 font-medium">Loading...</p>
          </div>
        </div>
      )}
    </nav>
  )
}
