/**
 * @jest-environment node
 *
 * Being signed in ends when the account says so: on every other device once somebody
 * changes the password, and everywhere once the account is gone. The tokens themselves
 * go on for months, so each has to be held against the account.
 */
jest.mock("next/server", () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }) },
}))
jest.mock("next-auth", () => ({
  __esModule: true,
  default: jest.fn(() => ({ handlers: {}, signIn: jest.fn(), signOut: jest.fn(), auth: jest.fn() })),
}))
jest.mock("next-auth/providers/credentials", () => ({ __esModule: true, default: (options: unknown) => options }))
const mockVerify = jest.fn()
jest.mock("jose", () => ({
  SignJWT: class {
    constructor(private claims: object) {}
    setProtectedHeader() { return this }
    setIssuedAt() { return this }
    setIssuer() { return this }
    setAudience() { return this }
    setExpirationTime() { return this }
    sign = async () => JSON.stringify(this.claims)
  },
  jwtVerify: (...a: unknown[]) => mockVerify(...a),
}))

import NextAuth from "next-auth"
import { compareSync, hashSync } from "bcryptjs"
import { requireApiUser, verifyRefreshToken } from "@/lib/apiAuth"
import { refreshTokens, signOutElsewhere } from "@/lib/services/authService"
import { ApiError } from "@/lib/apiResponse"
import { resetRateLimits } from "@/lib/rateLimit"

process.env.NEXTAUTH_SECRET = "test-secret-value-at-least-32-characters-long"
jest.requireActual("@/lib/auth")
const { jwt, session } = (NextAuth as unknown as jest.Mock).mock.calls[0][0].callbacks

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient
const NOON = new Date("2026-12-28T12:00:00.700Z")
const status = (e: unknown) => (e instanceof ApiError ? e.status : e)
const account = (given: object | null) => prisma.user.findUnique.mockResolvedValue(given)

beforeEach(() => {
  jest.useFakeTimers({ now: NOON, doNotFake: ["nextTick", "setImmediate"] })
  resetRateLimits()
  prisma.user.findUnique.mockReset()
  prisma.user.update.mockReset().mockResolvedValue({})
  prisma.pushSubscription = { deleteMany: jest.fn() }
  prisma.$transaction = jest.fn((all) => Promise.all(all))
})
afterEach(() => jest.useRealTimers())

describe("the phone's tokens", () => {
  const req = { headers: { get: () => "Bearer t" } } as unknown as Request
  /** A token made at `time`, of somebody who signed in at `since`. Older ones do not say. */
  const at = (time: string, since?: string) =>
    mockVerify.mockResolvedValue({ payload: { sub: "u1", iat: Date.parse(time) / 1000, since: since && Date.parse(since) } })

  it.each([
    ["an access token", () => requireApiUser(req)],
    ["a refresh token", async () => (await verifyRefreshToken("t")).userId],
  ])("%s counts from the last time that everybody was signed out", async (_, use) => {
    account({ sessionsFrom: new Date("2026-12-28T12:00:00Z") })
    at("2026-12-28T11:59:59Z")
    expect(status(await use().catch((e) => e))).toBe(401)
    at("2026-12-28T12:00:00Z") // the one that came with it
    expect(await use()).toBe("u1")
    account({ sessionsFrom: null })
    at("2020-01-01T00:00:00Z")
    expect(await use()).toBe("u1")
    account(null) // the account was deleted
    expect(status(await use().catch((e) => e))).toBe(401)
  })

  it("count from when somebody signed in, and not from when they were renewed", async () => {
    // Renewed just while the others were signed out, it would be good for ever.
    account({ sessionsFrom: new Date("2026-12-28T12:00:00Z") })
    at("2026-12-28T12:00:01Z", "2026-12-01T00:00:00Z")
    expect(status(await requireApiUser(req).catch((e) => e))).toBe(401)
    at("2026-12-28T12:00:01Z", "2026-12-28T12:00:00Z")
    expect(await requireApiUser(req)).toBe("u1")
  })

  it("are renewed with the time that they had", async () => {
    account({ id: "u1", email: "a@b.co", name: null, sessionsFrom: null })
    at("2026-12-20T00:00:00Z", "2026-12-01T00:00:00Z")
    const renewed = await refreshTokens({ refreshToken: "t" })
    for (const token of [renewed.accessToken, renewed.refreshToken]) {
      expect(JSON.parse(token)).toEqual({ sub: "u1", since: Date.parse("2026-12-01T00:00:00Z") })
    }
  })

  it("are not called wrong when the database is down: the phone would forget them", async () => {
    at("2026-12-28T12:00:00Z")
    prisma.user.findUnique.mockRejectedValue(new Error("db down"))
    await expect(requireApiUser(req)).rejects.toThrow("db down")
  })
})

describe("a browser", () => {
  it("remembers when somebody signed in, and is signed out by what came after that", async () => {
    // From before the password was looked at, for it may be changed just then.
    expect(await jwt({ token: {}, user: { id: "u1", since: 7 } })).toMatchObject({ id: "u1", signedInAt: 7 })
    const token = await jwt({ token: {}, user: { id: "u1" } })
    expect(token).toMatchObject({ id: "u1", signedInAt: NOON.getTime() })
    account({ sessionsFrom: null, name: "Dewi" })
    expect(await jwt({ token })).toMatchObject({ id: "u1", name: "Dewi" })
    account({ sessionsFrom: new Date("2026-12-28T13:00:00Z") })
    expect(await jwt({ token })).toBeNull()
    account(null)
    expect(await jwt({ token })).toBeNull()
  })

  it("that asked for it goes on with a new cookie, and a copy of the old one is over", async () => {
    const old = { id: "u1", signedInAt: 5000 }
    account({ sessionsFrom: NOON })
    mockVerify.mockResolvedValue({ payload: { sub: "u1", since: NOON.getTime() } })
    const renewed = await jwt({ token: old, trigger: "update", session: { renewed: "t" } })
    expect(renewed).toMatchObject({ id: "u1", signedInAt: NOON.getTime() })
    expect(await jwt({ token: renewed })).toMatchObject({ id: "u1", signedInAt: NOON.getTime() })
    expect(await jwt({ token: old })).toBeNull()
  })

  it.each([
    ["what the server did not sign", null],
    ["a token of somebody else", { sub: "u2", since: NOON.getTime() }],
    ["a token that is over itself", { sub: "u1", since: 4000 }],
  ])("gets no new cookie for %s", async (_, payload) => {
    // Whoever has a cookie can ask for this, also with one that is over.
    if (payload) mockVerify.mockResolvedValue({ payload })
    else mockVerify.mockRejectedValue(new Error("signature verification failed"))
    const ask = () => jwt({ token: { id: "u1", signedInAt: 5000 }, trigger: "update", session: { renewed: "t" } })
    account({ sessionsFrom: NOON })
    expect(await ask()).toBeNull()
    account({ sessionsFrom: new Date(4500) })
    expect(await ask()).toMatchObject({ id: "u1", signedInAt: 5000 })
  })

  it("that signed in before there was such a time goes on until somebody asks", async () => {
    account({ sessionsFrom: null, name: null })
    // From now on it can be told from the others, and is the same one however often it is
    // asked: the tries at the password are counted by that.
    const token = { id: "u1", iat: 5 }
    expect(await jwt({ token })).toMatchObject({ id: "u1", signedInAt: 5000 })
    jest.setSystemTime(NOON.getTime() + 60_000)
    expect(await jwt({ token })).toMatchObject({ id: "u1", signedInAt: 5000 })
    account({ sessionsFrom: NOON })
    expect(await jwt({ token })).toBeNull()
  })

  it("is not signed out because the database is down", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {})
    prisma.user.findUnique.mockRejectedValue(new Error("db down"))
    expect(await jwt({ token: { id: "u1", signedInAt: 5 } })).toEqual({ id: "u1", signedInAt: 5 })
  })

  it("is not signed in anew because the database is down", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {})
    prisma.user.findUnique.mockRejectedValueOnce(new Error("db down"))
    // It is renewed after this, with another time, and that is not when somebody signed in.
    const renewed = { ...(await jwt({ token: { id: "u1", iat: 5 } })), iat: NOON.getTime() / 1000 + 60 }
    account({ sessionsFrom: NOON })
    expect(await jwt({ token: renewed })).toBeNull()
  })

  it("has the id of the user in its session", async () => {
    expect(await session({ session: { user: {} }, token: { id: "u1", signedInAt: 5 } })).toEqual({ user: { id: "u1" }, signedInAt: 5 })
  })
})

describe("signing out everywhere else", () => {
  const user = { id: "u1", email: "a@b.co", name: null, password: hashSync("right password", 4) }
  const written = () => prisma.user.update.mock.calls[0][0]

  it("takes the password, and answers with what is needed to stay", async () => {
    account(user)
    const answer = await signOutElsewhere("u1", { password: "right password" }, 5000)
    expect(answer.user).toEqual({ id: "u1", email: "a@b.co", name: null })
    expect(JSON.parse(answer.refreshToken)).toEqual({ sub: "u1", since: NOON.getTime() })
    // Not even the tokens that it had: they may be what was stolen.
    expect(written()).toEqual({ where: { id: "u1" }, data: { sessionsFrom: NOON, calendarToken: null } })
  })

  it("changes the password as well when there is a new one", async () => {
    account(user)
    await signOutElsewhere("u1", { password: "right password", newPassword: "a better one" }, 5000)
    expect(compareSync("a better one", written().data.password)).toBe(true)
    expect(written().data.sessionsFrom).toBeInstanceOf(Date)
  })

  it("sends no more reminders to the others, but still to this browser", async () => {
    account(user)
    await signOutElsewhere("u1", { password: "right password", keep: "https://push/me" }, 5000)
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", endpoint: { not: "https://push/me" } },
    })
  })

  it.each([
    [{ password: "wrong password" }, 401],
    [{ password: "right password", newPassword: "short" }, undefined],
  ])("does nothing with %j", async (input, code) => {
    account(user)
    const failed = await signOutElsewhere("u1", input, 5000).catch((e) => e)
    if (code) expect(status(failed)).toBe(code)
    expect(failed).toBeInstanceOf(Error)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("stops guessing at the password after ten, on that device alone", async () => {
    account(user)
    const guess = () => signOutElsewhere("u1", { password: "a guess" }, 5000).catch(status)
    for (let i = 0; i < 10; i++) expect(await guess()).toBe(401)
    expect(await guess()).toBe(429)
    // The owner is not to be kept from throwing out whoever that was.
    expect(await signOutElsewhere("u1", { password: "right password" }, 6000)).toHaveProperty("accessToken")
  })
})
