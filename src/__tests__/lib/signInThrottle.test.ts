/**
 * @jest-environment node
 *
 * The web sign-in's throttle, driven through the real `authorize`.
 *
 * Only NextAuth itself is replaced (it is ESM and wants a running app); the
 * limiter and the password check are the real ones, because the bug lived in how
 * they were combined.
 */
jest.mock("next-auth", () => ({
  __esModule: true,
  default: jest.fn(() => ({ handlers: {}, signIn: jest.fn(), signOut: jest.fn(), auth: jest.fn() })),
}))
jest.mock("@/lib/apiAuth", () => ({}))
jest.mock("next-auth/providers/credentials", () => ({
  __esModule: true,
  default: (options: unknown) => options,
}))

import NextAuth from "next-auth"
import bcrypt, { hashSync } from "bcryptjs"
import { resetRateLimits } from "@/lib/rateLimit"

// jest.setup.js mocks "@/lib/auth" for everyone else; this suite is about the real one.
jest.requireActual("@/lib/auth")
const { authorize } = (NextAuth as unknown as jest.Mock).mock.calls[0][0].providers[0]

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

const RIGHT = "the-right-password"
const HASH = hashSync(RIGHT, 4)

const signIn = (password: string, ip: string, email = "owner@example.com") =>
  authorize({ email, password }, new Request("http://x/", { headers: { "x-forwarded-for": ip } }))

beforeEach(() => {
  resetRateLimits()
  prisma.user.findFirst.mockReset()
  prisma.user.findFirst.mockResolvedValue({ id: "u1", email: "owner@example.com", password: HASH })
})

it("lets someone sign in as often as they like with the right password", async () => {
  for (let i = 0; i < 12; i++) {
    expect(await signIn(RIGHT, "10.0.0.1")).toMatchObject({ id: "u1" })
  }
})

it("does not add the owner's own sign-ins to a stranger's wrong guesses", async () => {
  // Six sign-ins and five guesses made eleven, and the owner was then refused
  // with the right password for the rest of the window.
  for (let i = 0; i < 6; i++) await signIn(RIGHT, "10.0.0.1")
  for (let i = 0; i < 5; i++) await signIn("a-wrong-guess", `203.0.113.${i}`)

  expect(await signIn(RIGHT, "10.0.0.1")).toMatchObject({ id: "u1" })
})

it("compares the password without an account as well, or the time that takes would tell", async () => {
  const compared = jest.spyOn(bcrypt, "compare")
  prisma.user.findFirst.mockResolvedValue(null)
  expect(await signIn(RIGHT, "10.0.0.1", "nobody@example.com")).toBeNull()
  expect(compared).toHaveBeenCalledTimes(1)
  compared.mockRestore()
})

it("still stops guessing at one account after ten wrong passwords", async () => {
  for (let i = 0; i < 10; i++) expect(await signIn("a-wrong-guess", `203.0.113.${i}`)).toBeNull()

  expect(await signIn(RIGHT, "203.0.113.99")).toBeNull()
})

it("still stops a burst of guesses sent all at once", async () => {
  // Counting a guess only after the password check would let every one of these
  // through, since none has failed yet when the others are let in.
  await Promise.all(
    Array.from({ length: 50 }, (_, i) => signIn("a-wrong-guess", `203.0.113.${i}`)),
  )

  expect(prisma.user.findFirst).toHaveBeenCalledTimes(10)
})

it("does not let a host clear its record by signing in to an account of its own", async () => {
  const host = "203.0.113.7"
  for (let i = 0; i < 9; i++) await signIn("a-wrong-guess", host, `victim${i}@example.com`)
  await signIn(RIGHT, host, "attacker@example.com")
  await signIn("a-wrong-guess", host, "victim9@example.com")

  expect(await signIn(RIGHT, host, "victim10@example.com")).toBeNull()
})
