/**
 * @jest-environment node
 *
 * The pages around a demo, as the server makes them.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { redirect } from "next/navigation"
import SignInPage from "@/app/auth/signin/page"
import SignUpPage from "@/app/auth/signup/page"
import RootLayout, { generateMetadata } from "@/app/layout"
import Home from "@/app/page"
import { auth } from "@/lib/auth"
import { DEMO_MS, setDemo } from "@/lib/demo"

jest.mock("@/app/globals.css", () => ({}))
jest.mock("@/components/Providers", () => ({ children }: { children: React.ReactNode }) => children)
jest.mock("@/components/Navigation", () => () => null)
jest.mock("@/components/chat/ChatWidget", () => () => null)
jest.mock("@/components/reminders/ReminderDispatcher", () => () => null)
jest.mock("@/components/search/CommandPalette", () => () => null)
jest.mock("@/components/tasks/TaskPanel", () => () => null)
jest.mock("@/components/timer/FocusDock", () => () => null)
jest.mock("next/navigation", () => ({
  usePathname: () => "/today",
  redirect: jest.fn(() => {
    throw new Error("NEXT_REDIRECT")
  }),
}))
let mockLanguage = "en"
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ "accept-language": mockLanguage, "x-utc-offset": "420" }),
}))

const html = async (page: Promise<React.ReactNode>) => renderToStaticMarkup(<>{await page}</>)
beforeEach(() => {
  jest.clearAllMocks()
  mockLanguage = "en"
  jest.mocked(auth).mockResolvedValue(null as never)
  setDemo(true)
})
afterEach(() => setDemo(false))

it("the first page has a button, and nobody is asked to sign in", async () => {
  expect(await html(Home())).toContain("Try the demo")
  expect(await html(Home())).not.toContain("/auth/")
  setDemo(false)
  expect(await html(Home())).not.toContain("Try the demo")
  expect(await html(Home())).toContain("/auth/signin")
})

it("signing in and signing up lead back to it", () => {
  expect(() => SignInPage()).toThrow("NEXT_REDIRECT")
  expect(() => SignUpPage()).toThrow("NEXT_REDIRECT")
  expect(jest.mocked(redirect).mock.calls).toEqual([["/"], ["/"]])
})

it("search engines are asked to leave it out, and not the other server", async () => {
  expect((await generateMetadata()).robots).toEqual({ index: false })
  setDemo(false)
  expect(await generateMetadata()).not.toHaveProperty("robots")
})

describe("the bar over every page", () => {
  const signedInAt = Date.parse("2027-01-02T07:20:00Z") // 14.20 in Jakarta
  const page = () => html(RootLayout({ children: "The page" }))

  it.each([["en", "5:20 PM"], ["id-ID,id", "17.20"]])("says in %s when the demo ends, by the visitor's clock", async (language, time) => {
    mockLanguage = language
    jest.mocked(auth).mockResolvedValue({ user: { id: "u1" }, signedInAt } as never)
    expect(await page()).toContain(time)
  })

  it("is not there without a demo, here or on another server", async () => {
    expect(await page()).not.toContain("demo")
    setDemo(false)
    jest.mocked(auth).mockResolvedValue({ user: { id: "u1" }, signedInAt: Date.now() - DEMO_MS / 2 } as never)
    expect(await page()).not.toContain("demo")
  })
})
