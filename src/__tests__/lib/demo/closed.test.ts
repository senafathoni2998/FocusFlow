/**
 * @jest-environment node
 *
 * What a demo keeps from strangers. Each is closed where every caller comes past, with the
 * keys that the server may have, and is as it was on any other server.
 */
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { makeCalendarLink } from "@/app/actions/calendar"
import { savePushSubscription, getPushPublicKey, sendTestPushNotification } from "@/app/actions/push"
import { POST as importFile } from "@/app/api/import/route"
import { getAIClient, listProviderStatus } from "@/lib/aiProviders"
import { auth } from "@/lib/auth"
import { setDemo } from "@/lib/demo"
import { tooMuch } from "@/lib/demo/limits"
import { generateInsights } from "@/lib/openai"
import { resetRateLimits } from "@/lib/rateLimit"
import { isSignupOpen } from "@/lib/signupPolicy"
import { pushConfig } from "@/lib/webPush"
import { generateWeeklyReview } from "@/lib/weeklyReview"

jest.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }))
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/server", () => ({ NextResponse: { json: (_: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200 }) } }))
jest.mock("@/lib/services/importService", () => ({ importExport: jest.fn(async () => ({ added: {} })) }))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient
prisma.pushSubscription = { upsert: jest.fn(async () => ({ id: "s1" })), findMany: jest.fn(async () => []) }

const before = { ...process.env }
beforeEach(() => {
  jest.clearAllMocks()
  resetRateLimits()
  jest.mocked(auth).mockResolvedValue({ user: { id: "u1" } } as never)
  Object.assign(process.env, { ALLOW_SIGNUP: "true", GROQ_API_KEY: "k", VAPID_PUBLIC_KEY: "p", VAPID_PRIVATE_KEY: "q" })
})
afterEach(() => {
  setDemo(false)
  process.env = { ...before }
})

const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "x", auth: "y" } }
const sent = () => importFile({ headers: new Headers(), body: new Blob(["{}"]).stream() } as unknown as Request)

describe("in a demo", () => {
  beforeEach(() => setDemo(true))

  it("nobody signs up, whatever the server is told", () => expect(isSignupOpen()).toBe(false))

  it("no model is asked, also with a key", () => {
    expect(getAIClient("groq")).toBeNull()
    expect(listProviderStatus().filter((p) => p.configured)).toEqual([])
  })

  it("the dashboard has its own advice then, and does not complain", async () => {
    const week = { completedTasks: [], pendingTasks: [], sessions: [], habits: [], goals: [] }
    const [tips, review] = [await generateInsights([], []), await generateWeeklyReview(week)]
    expect([tips.error, review.error]).toEqual([undefined, undefined])
    expect([tips.insights.length, review.plan.length].every(Boolean)).toBe(true)
  })

  it("the server sends nothing to an address that somebody gave it", async () => {
    expect(pushConfig()).toBeNull()
    expect(await getPushPublicKey()).toBeNull()
    expect(await savePushSubscription(subscription)).toEqual({ error: "Not available in the demo." })
    expect(prisma.pushSubscription.upsert).not.toHaveBeenCalled()
    expect(await sendTestPushNotification()).toMatchObject({ sent: 0 })
  })

  it("there is no link that can be opened without signing in", async () => {
    expect(await makeCalendarLink()).toEqual({ error: "Not available in the demo." })
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("no file is taken in", async () => expect((await sent()).status).toBe(403))
})

it("is all there on any other server", async () => {
  expect(isSignupOpen()).toBe(true)
  expect(getAIClient("groq")).not.toBeNull()
  expect(await getPushPublicKey()).toBe("p")
  expect(await savePushSubscription(subscription)).toMatchObject({ success: true })
  expect(await makeCalendarLink()).toMatchObject({ success: true })
  expect((await sent()).status).toBe(200)
})

describe("what one demo may change", () => {
  const change = (headers: Record<string, string>, id = "u1", sent = "") =>
    tooMuch({ headers: new Headers(headers), auth: { user: { id } }, body: new Blob([sent]).stream() })

  it.each([["0", null], ["2", null], ["10240", null], ["10241", 413], ["1000000", 413], ["a lot", 413]])(
    "is of a size that can be written by hand: %s bytes",
    async (bytes, answer) => expect(await change({ "content-length": bytes })).toBe(answer),
  )

  it("is measured when it does not say, as what Next.js sends on by itself", async () => {
    expect(await change({}, "u1", "x".repeat(10_240))).toBeNull()
    expect(await change({}, "u1", "x".repeat(10_241))).toBe(413)
    expect(await change({}, "u1", "x".repeat(5_000_000))).toBe(413)
  })

  it("is not what a page only asks, which each that is open does every minute", async () => {
    for (let i = 0; i < 1100; i++) expect(await change({ "content-length": "2" })).toBeNull()
    expect(await change({}, "u1", "[]")).toBeNull()
    for (let i = 0; i < 1000; i++) expect(await change({ "content-length": "40" })).toBeNull()
  })

  it("is a thousand things, and no more", async () => {
    for (let i = 0; i < 1000; i++) expect(await change({ "content-length": "40" })).toBeNull()
    expect(await change({ "content-length": "40" })).toBe(429)
    expect(await change({ "content-length": "40" }, "u2")).toBeNull()
  })
})

/**
 * What the cookie of a visitor gets them through each route. One that is not in here fails the
 * test: say which it is, and close it if a stranger has no business there.
 */
const OPEN = ["ai/insights", "ai/weekly-review", "analytics", "auth/[...nextauth]", "export", "health", "reminders/due", "reminders/snooze"]
const CLOSED = [
  "ai/quick-add", "ai/subtasks", "ai/task-edit", "chat", // no model
  "auth/signup", "sign-out-others", // no password
  "calendar/[file]", "import",
  "cron/reminders", // its own secret
]
it("every route is known to be open in a demo or closed", () => {
  const api = join(process.cwd(), "src/app/api")
  const routes = (readdirSync(api, { recursive: true }) as string[]).filter((f) => f.endsWith("route.ts")).map((f) => f.slice(0, -"/route.ts".length))
  expect(routes.filter((r) => !r.startsWith("v1/")).sort()).toEqual([...OPEN, ...CLOSED].sort())

  // Those of the phone take no cookie, and a token only for a password.
  const noToken = routes.filter((r) => r.startsWith("v1/") && !/requireApi(User|Session)\(/.test(readFileSync(join(api, r, "route.ts"), "utf8")))
  expect(noToken.sort()).toEqual(["v1/auth/login", "v1/auth/refresh", "v1/auth/register"])
})
