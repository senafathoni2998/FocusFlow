"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link, { useLinkStatus } from "next/link"
import { usePathname } from "next/navigation"
import { signOut } from "next-auth/react"
import { openSearch } from "@/components/search/CommandPalette"
import Mark from "@/components/ui/Mark"
import { UNREACHABLE } from "@/lib/answered"
import { HOME } from "@/lib/home"
import { useT } from "@/lib/i18n/client"

const PAGES: { href: string; label: string; icon: ReactNode }[] = [
  {
    href: HOME,
    label: "Today",
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M18 6l-1.4 1.4M7.4 16.6L6 18" />
      </>
    ),
  },
  {
    href: "/upcoming",
    label: "Upcoming",
    icon: (
      <>
        <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
        <path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" />
      </>
    ),
  },
  { href: "/tasks", label: "Tasks", icon: <path d="M9 6.5h11M9 12h11M9 17.5h11M4.6 6.5h.01M4.6 12h.01M4.6 17.5h.01" /> },
  {
    href: "/habits",
    label: "Habits",
    icon: (
      <path d="M4.5 11.5A7.6 7.6 0 0 1 18 7.2l2 1.9M20 4.8v4.3h-4.3M19.5 12.5A7.6 7.6 0 0 1 6 16.8l-2-1.9M4 19.2v-4.3h4.3" />
    ),
  },
  { href: "/goals", label: "Goals", icon: <path d="M6 21V4.5M6 5.5c4-2.4 7.5 2 12.5 0v8.5c-5 2-8.5-2.4-12.5 0" /> },
  {
    href: "/timer",
    label: "Timer",
    icon: (
      <>
        <circle cx="12" cy="13.5" r="7" />
        <path d="M12 9.5v4l2.5 2M9.5 3.5h5" />
      </>
    ),
  },
  { href: "/dashboard", label: "Dashboard", icon: <path d="M5.5 20v-8.5M12 20V4.5M18.5 20v-5.5" /> },
  {
    href: "/settings",
    label: "Settings",
    icon: (
      <>
        <path d="M4 7.5h8.5M17.5 7.5H20M4 16.5h2.5M11.5 16.5H20" />
        <circle cx="15" cy="7.5" r="2.3" />
        <circle cx="9" cy="16.5" r="2.3" />
      </>
    ),
  },
]

const Icon = ({ children }: { children: ReactNode }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="h-6 w-6 flex-none"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
)

/** A page can take a moment to come. This says that it is on its way, and gets in nobody's. */
function OnItsWay() {
  const { pending } = useLinkStatus()
  return pending ? (
    <span aria-hidden="true" className="fixed inset-x-0 top-0 z-50 h-1 bg-primary-600 animate-pulse" />
  ) : null
}

const ITEM =
  "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-gray-700 hover:bg-gray-100 lg:flex-col lg:gap-1 lg:px-1 lg:py-1.5 lg:text-xs"
const BUTTON = "rounded-lg p-2 text-gray-700 hover:bg-gray-100 lg:hidden"

/** The pages of the app: at the side where there is room, and behind a button on a phone. */
export default function Navigation() {
  const t = useT()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  // Not before the next page is there: until then the menu shows that it is on its way.
  useEffect(() => setOpen(false), [pathname])

  return (
    // The id makes room: see --menu in globals.css.
    <header
      id="menu"
      className="sticky top-0 z-40 border-b border-gray-200 bg-white lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-[var(--menu)] lg:flex-col lg:border-b-0 lg:border-r"
    >
      <div className="flex h-14 items-center gap-1 px-3 lg:h-auto lg:justify-center lg:px-0 lg:py-3">
        <Link href={HOME} prefetch={false} aria-label="FocusFlow" className="flex items-center gap-2.5 rounded-lg p-1 font-bold text-gray-900">
          <Mark className="h-8 w-8 lg:h-9 lg:w-9" />
          <span className="text-lg lg:hidden">FocusFlow</span>
        </Link>
        <span className="flex-1 lg:hidden" />
        <button type="button" onClick={openSearch} aria-label={t("Search")} className={BUTTON}>
          <Icon>{SEARCH}</Icon>
        </button>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-label={t("Menu")}
          aria-expanded={open}
          className={BUTTON}
        >
          <Icon>{open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 6.5h16M4 12h16M4 17.5h16" />}</Icon>
        </button>
      </div>

      <nav
        aria-label={t("Pages")}
        className={`${open ? "flex" : "hidden"} flex-col gap-0.5 border-t border-gray-200 p-3 lg:flex lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:border-t-0 lg:px-1.5 lg:pb-3 lg:pt-0`}
      >
        <button type="button" onClick={openSearch} title="Ctrl K" className={`${ITEM} hidden lg:flex`}>
          <Icon>{SEARCH}</Icon>
          {t("Search")}
        </button>
        {PAGES.map(({ href, label, icon }) => (
          <Link
            key={href}
            href={href}
            prefetch={false} // or every page that is opened asks the server for all the others
            aria-current={pathname === href ? "page" : undefined}
            onClick={() => pathname === href && setOpen(false)}
            className={`${ITEM} ${href === "/settings" ? "lg:mt-auto" : ""} ${
              pathname === href ? "bg-primary-100 font-medium text-primary-700 hover:bg-primary-100" : ""
            }`}
          >
            <Icon>{icon}</Icon>
            {t(label)}
            <OnItsWay />
          </Link>
        ))}
        <button
          type="button"
          onClick={() => signOut({ callbackUrl: "/auth/signin" }).catch(() => alert(t(UNREACHABLE)))}
          className={ITEM}
        >
          <Icon>
            <path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M15.5 8l4 4-4 4M19 12H9.5" />
          </Icon>
          {t("Sign Out")}
        </button>
      </nav>
    </header>
  )
}

const SEARCH = (
  <>
    <circle cx="11" cy="11" r="6.2" />
    <path d="M15.7 15.7L20 20" />
  </>
)
