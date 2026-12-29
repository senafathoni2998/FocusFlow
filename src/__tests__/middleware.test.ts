/**
 * The middleware itself, given a session the way `auth()` gives it one. (These tests
 * used to run a copy of it, and went on passing whatever the real one did.)
 */
jest.mock("@/lib/auth", () => ({ auth: (handler: unknown) => handler }))
jest.mock("next/server", () => ({ NextResponse: { redirect: (url: URL) => url.href } }))

import middleware, { config } from "@/middleware"

const ORIGIN = "https://example.com:3000"
const visit = (path: string, auth: unknown) =>
  (middleware as unknown as (req: unknown) => unknown)({
    nextUrl: new URL(path, ORIGIN),
    url: ORIGIN + path,
    auth,
  })
const signedIn = { user: { id: "123" } }

it.each(["/auth/signin", "/auth/signup", "/auth/signin?callbackUrl=/tasks", "/auth/signup/complete"])(
  "sends who is signed in from %s to the first page",
  (path) => {
    expect(visit(path, signedIn)).toBe(`${ORIGIN}/today`)
  },
)

it.each(["/", "/today", "/dashboard", "/tasks", "/auth/error"])("lets them through to %s", (path) => {
  expect(visit(path, signedIn)).toBeUndefined()
})

it.each(["/auth/signin", "/auth/signup", "/", "/today"])("leaves anybody else to %s itself", (path) => {
  expect(visit(path, null)).toBeUndefined()
})

it("stays out of the way of the API and of files", () => {
  const seen = new RegExp(`^${config.matcher[0]}$`)
  expect(["/today", "/auth/signin"].every((path) => seen.test(path))).toBe(true)
  expect(["/api/health", "/_next/static/a.js", "/favicon.ico"].some((path) => seen.test(path))).toBe(false)
})
