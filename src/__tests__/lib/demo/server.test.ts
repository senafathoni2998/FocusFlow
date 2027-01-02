/**
 * @jest-environment node
 *
 * Opening a demo, starting one, and clearing them away. What it does to a real database is
 * tried in e2e-demo/.
 */
import NextAuth from "next-auth"
import { compare } from "bcryptjs"
import { DEMO_MS, isDemo, setDemo } from "@/lib/demo"
import { openDemo, startDemo, sweepDemos } from "@/lib/demo/server"
import { resetRateLimits } from "@/lib/rateLimit"
import { isSignedIn } from "@/lib/signedIn"

let mockLanguage = "en"
jest.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-utc-offset": "420", "accept-language": mockLanguage }),
  cookies: async () => ({ get: () => undefined }),
}))

jest.mock("next-auth", () => ({ __esModule: true, default: jest.fn(() => ({})) }))
jest.mock("next-auth/providers/credentials", () => ({ __esModule: true, default: (options: unknown) => options }))
jest.mock("@/lib/apiAuth", () => ({}))
jest.requireActual("@/lib/auth")
const { providers, events } = (NextAuth as unknown as jest.Mock).mock.calls[0][0]

const MINUTE = 60_000
const ROWS = ["list", "tag", "goal", "recurrenceRule", "task", "taskTag", "reminder", "habit", "habitCheckIn", "focusSession", "savedFilter"]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient
Object.assign(prisma.user, { count: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() })
for (const model of ROWS) prisma[model] = { ...prisma[model], createMany: jest.fn((args) => args) }
prisma.$transaction = jest.fn(async (all) => all)

const DEMOS = { email: { endsWith: "@demo.invalid" } }
const visit = (ip: string, headers = {}) =>
  startDemo(new Request("http://x/", { headers: { "x-forwarded-for": ip, ...headers } }))

let day = 0
beforeEach(() => {
  jest.useFakeTimers({ now: Date.UTC(2027, 0, ++day, 8) }) // another one for each, as it counts by the hour
  jest.clearAllMocks()
  resetRateLimits()
  setDemo(false)
  delete process.env.DEMO
  mockLanguage = "en"
  prisma.user.count.mockResolvedValue(0)
  prisma.user.findMany.mockResolvedValue([])
  prisma.user.create.mockImplementation((args: unknown) => args)
  for (const say of ["error", "warn"] as const) jest.spyOn(console, say).mockImplementation(() => {})
})
afterEach(() => jest.useRealTimers())

describe("a server", () => {
  it.each([undefined, "", "false", "0"])("is no demo with DEMO=%s, and is not looked into", async (told) => {
    if (told !== undefined) process.env.DEMO = told
    await openDemo()
    expect(isDemo()).toBe(false)
    expect(prisma.user.count).not.toHaveBeenCalled()
  })

  it.each(["true", " TRUE ", "1", "yes", "on"])("is one with DEMO=%s", async (told) => {
    process.env.DEMO = told
    await openDemo()
    expect(isDemo()).toBe(true)
    expect(prisma.user.count).toHaveBeenCalledWith({ where: { NOT: DEMOS } })
  })

  it("stays as it was with somebody's account in the database, and deletes nothing", async () => {
    process.env.DEMO = "true"
    prisma.user.count.mockResolvedValue(1)
    await openDemo()
    await jest.advanceTimersByTimeAsync(24 * 60 * MINUTE)
    expect(isDemo()).toBe(false)
    expect(prisma.user.deleteMany).not.toHaveBeenCalled()
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  it("answers nobody before it knows, with a database that is not there yet", async () => {
    process.env.DEMO = "true"
    prisma.user.count.mockRejectedValueOnce(new Error("ECONNREFUSED")).mockRejectedValueOnce(new Error("ECONNREFUSED"))
    const ready = jest.fn()
    void openDemo().then(ready)
    await jest.advanceTimersByTimeAsync(9_000)
    expect(ready).not.toHaveBeenCalled()
    await jest.advanceTimersByTimeAsync(1_000)
    expect(ready).toHaveBeenCalled()
    expect(isDemo()).toBe(true)
  })

  it("clears away every ten minutes what is over, also after it failed to", async () => {
    process.env.DEMO = "true"
    prisma.user.deleteMany.mockRejectedValueOnce(new Error("ECONNRESET"))
    await openDemo()
    await jest.advanceTimersByTimeAsync(30 * MINUTE)
    expect(prisma.user.deleteMany).toHaveBeenCalledTimes(3)
    expect(prisma.user.deleteMany).toHaveBeenLastCalledWith({
      where: { ...DEMOS, createdAt: { lte: new Date(Date.now() - DEMO_MS) } },
    })
  })
})

describe("a demo", () => {
  it("is not to be had from any other server", async () => {
    expect(await visit("10.0.0.1")).toBeNull()
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })

  it("is an account with a week in it, which no password opens", async () => {
    setDemo(true)
    const user = await visit("10.0.0.1")
    expect(user).toEqual({ id: expect.any(String), email: `${user!.id}@demo.invalid`, name: "Alex", since: Date.now() })

    // All of it, or nothing.
    expect(prisma.$transaction).toHaveBeenCalledTimes(1)
    const { data } = prisma.user.create.mock.calls[0][0]
    expect(data).toMatchObject({ id: user!.id, email: user!.email, name: "Alex", focusGoalMin: 150 })
    for (const guess of ["", "!", "password", data.password]) expect(await compare(guess, data.password)).toBe(false)
    for (const model of ROWS) expect(prisma[model].createMany.mock.calls[0][0].data.length).toBeGreaterThan(0)
    expect(prisma.$transaction.mock.calls[0][0]).toHaveLength(1 + ROWS.length)
  })

  it("speaks the language of the visitor", async () => {
    setDemo(true)
    mockLanguage = "id-ID,id;q=0.9"
    await visit("10.0.0.1")
    expect(prisma.list.createMany.mock.calls[0][0].data[0].name).toBe("Kerja")
  })

  it("can be had ten times an hour by one visitor, who is told apart by what Cloudflare says", async () => {
    setDemo(true)
    const proxy = "172.70.1.1" // the same for everybody
    for (let i = 0; i < 10; i++) expect(await visit(proxy, { "cf-connecting-ip": "203.0.113.7" })).not.toBeNull()
    expect(await visit(proxy, { "cf-connecting-ip": "203.0.113.7" })).toBeNull()
    expect(await visit(proxy, { "cf-connecting-ip": "203.0.113.8" })).not.toBeNull()
    expect(await visit(proxy)).not.toBeNull()
    jest.advanceTimersByTime(60 * MINUTE)
    expect(await visit(proxy, { "cf-connecting-ip": "203.0.113.7" })).not.toBeNull()
  })

  it("does not believe anybody else who writes what Cloudflare would", async () => {
    setDemo(true)
    let started = 0
    for (let i = 0; i < 30; i++) if (await visit("198.51.100.4", { "cf-connecting-ip": `203.0.113.${i}` })) started++
    expect(started).toBe(10)
  })

  it("can be had 120 times an hour by all of them, also by one with no end of addresses", async () => {
    setDemo(true)
    let started = 0
    for (let i = 0; i < 12_000; i++) if (await visit(`10.0.${i >> 8}.${i % 256}`)) started++
    expect(started).toBe(120)
    jest.advanceTimersByTime(60 * MINUTE)
    expect(await visit("10.0.0.1")).not.toBeNull()
  })

  it("can still be had by others when one asks all the time", async () => {
    setDemo(true)
    for (let i = 0; i < 500; i++) await visit("10.0.0.1")
    expect(await visit("10.0.0.2")).not.toBeNull()
  })

  it("takes the place of what is over, and of the oldest when there are sixty", async () => {
    setDemo(true)
    prisma.user.findMany.mockResolvedValue([{ id: "old" }, { id: "older" }])
    await visit("10.0.0.1")
    expect(prisma.user.findMany).toHaveBeenCalledWith({ where: DEMOS, orderBy: { createdAt: "desc" }, skip: 59, select: { id: true } })
    expect(prisma.user.deleteMany.mock.calls).toEqual([
      [{ where: { ...DEMOS, createdAt: { lte: new Date(Date.now() - DEMO_MS) } } }],
      [{ where: { id: { in: ["old", "older"] }, ...DEMOS } }],
    ])
  })

  it("is deleted by signing out, and nothing is anywhere else", async () => {
    await events.signOut({ token: { id: "u1" } })
    expect(prisma.user.deleteMany).not.toHaveBeenCalled()
    setDemo(true)
    await events.signOut({ token: null }) // a cookie that can't be read
    await events.signOut({ token: { id: "u1" } })
    expect(prisma.user.deleteMany.mock.calls).toEqual([[{ where: { id: "u1", ...DEMOS } }]])
  })

  it("is another way to sign in, next to the one with a password", async () => {
    expect(providers.map((p: { id?: string }) => p.id)).toEqual([undefined, "demo"])
    expect(await providers[1].authorize({}, new Request("http://x/"))).toBeNull()
    setDemo(true)
    expect(await providers[1].authorize({}, new Request("http://x/"))).toMatchObject({ name: "Alex" })
  })

  it("is over after three hours, whether it was cleared away or not", async () => {
    const at = Date.now()
    setDemo(true)
    jest.advanceTimersByTime(DEMO_MS - 1)
    expect(await isSignedIn("u1", at)).not.toBeNull()
    jest.advanceTimersByTime(1)
    expect(await isSignedIn("u1", at)).toBeNull()
    setDemo(false) // and nowhere else
    expect(await isSignedIn("u1", at)).not.toBeNull()
  })
})

it("sweeps only what is a demo", async () => {
  await sweepDemos()
  expect(prisma.user.deleteMany.mock.calls.every(([{ where }]: [{ where: object }]) => "email" in where)).toBe(true)
})
