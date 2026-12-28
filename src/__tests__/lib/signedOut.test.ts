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
    setProtectedHeader() { return this }
    setIssuedAt() { return this }
    setIssuer() { return this }
    setAudience() { return this }
    setExpirationTime() { return this }
    sign = async () => "a new token"
  },
  jwtVerify: (...a: unknown[]) => mockVerify(...a),
}))

import NextAuth from "next-auth"
import { compareSync, hashSync } from "bcryptjs"
import { requireApiUser, verifyRefreshToken } from "@/lib/apiAuth"
import { signOutElsewhere } from "@/lib/services/authService"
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
  const at = (time: string) => mockVerify.mockResolvedValue({ payload: { sub: "u1", iat: Date.parse(time) / 1000 } })

  it.each([
    ["an access token", () => requireApiUser(req)],
    ["a refresh token", () => verifyRefreshToken("t")],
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

  it("are not called wrong when the database is down: the phone would forget them", async () => {
    at("2026-12-28T12:00:00Z")
    prisma.user.findUnique.mockRejectedValue(new Error("db down"))
    await expect(requireApiUser(req)).rejects.toThrow("db down")
  })
})

describe("a browser", () => {
  it("remembers when somebody signed in, and is signed out by what came after that", async () => {
    const token = await jwt({ token: {}, user: { id: "u1" } })
    expect(token).toMatchObject({ id: "u1", signedInAt: NOON.getTime() })
    account({ sessionsFrom: null, name: "Dewi" })
    expect(await jwt({ token })).toMatchObject({ id: "u1", name: "Dewi" })
    account({ sessionsFrom: new Date("2026-12-28T13:00:00Z") })
    expect(await jwt({ token })).toBeNull()
    account(null)
    expect(await jwt({ token })).toBeNull()
  })

  it("that asked for it stays, and no other one", async () => {
    account({ sessionsFrom: NOON, sessionKept: new Date(5000) })
    expect(await jwt({ token: { id: "u1", signedInAt: 5000 } })).toMatchObject({ id: "u1", signedInAt: 5000 })
    expect(await jwt({ token: { id: "u1", signedInAt: 5001 } })).toBeNull()
  })

  it("that signed in before there was such a time goes on until somebody asks", async () => {
    account({ sessionsFrom: null, name: null })
    // From now on it can be told from the others.
    expect(await jwt({ token: { id: "u1" } })).toMatchObject({ id: "u1", signedInAt: NOON.getTime() })
    account({ sessionsFrom: NOON })
    expect(await jwt({ token: { id: "u1" } })).toBeNull()
  })

  it("is not signed out because the database is down", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {})
    prisma.user.findUnique.mockRejectedValue(new Error("db down"))
    expect(await jwt({ token: { id: "u1", signedInAt: 5 } })).toEqual({ id: "u1", signedInAt: 5 })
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
    expect(await signOutElsewhere("u1", { password: "right password" })).toMatchObject({
      user: { id: "u1", email: "a@b.co" }, accessToken: "a new token", refreshToken: "a new token",
    })
    // To the second, as a token has it: the new one is to count.
    expect(written()).toEqual({
      where: { id: "u1" }, data: { sessionsFrom: new Date("2026-12-28T12:00:00Z"), sessionKept: null },
    })
  })

  it("keeps the browser that asks", async () => {
    account(user)
    await signOutElsewhere("u1", { password: "right password" }, 5000)
    expect(written().data.sessionKept).toEqual(new Date(5000))
  })

  it("changes the password as well when there is a new one", async () => {
    account(user)
    await signOutElsewhere("u1", { password: "right password", newPassword: "a better one" })
    expect(compareSync("a better one", written().data.password)).toBe(true)
    expect(written().data.sessionsFrom).toBeInstanceOf(Date)
  })

  it("sends no more reminders to the others, but still to this browser", async () => {
    account(user)
    await signOutElsewhere("u1", { password: "right password", keep: "https://push/me" })
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", endpoint: { not: "https://push/me" } },
    })
  })

  it.each([
    [{ password: "wrong password" }, 401],
    [{ password: "right password", newPassword: "short" }, undefined],
  ])("does nothing with %j", async (input, code) => {
    account(user)
    const failed = await signOutElsewhere("u1", input).catch((e) => e)
    if (code) expect(status(failed)).toBe(code)
    expect(failed).toBeInstanceOf(Error)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("stops guessing at the password after ten", async () => {
    account(user)
    const guess = () => signOutElsewhere("u1", { password: "a guess" }).catch(status)
    for (let i = 0; i < 10; i++) expect(await guess()).toBe(401)
    expect(await guess()).toBe(429)
  })
})
