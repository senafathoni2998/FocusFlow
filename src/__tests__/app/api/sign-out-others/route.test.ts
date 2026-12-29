/**
 * @jest-environment node
 */
import { ZodError } from "zod"
import { POST } from "@/app/api/sign-out-others/route"
import { tooManyRequests, unauthorized } from "@/lib/apiResponse"

jest.mock("next/server", () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200, json: async () => body }) },
}))
jest.mock("@/lib/auth", () => ({ auth: jest.fn(), unstable_update: jest.fn() }))
jest.mock("@/lib/services/authService", () => ({ signOutElsewhere: jest.fn() }))
const { auth, unstable_update: renew } = jest.requireMock("@/lib/auth") as Record<string, jest.Mock>
const { signOutElsewhere } = jest.requireMock("@/lib/services/authService") as Record<string, jest.Mock>

const post = async (body: unknown = { password: "the old one" }) => {
  const res = await POST({ json: async () => body } as Request)
  return [res.status, await res.json()]
}

beforeEach(() => {
  auth.mockReset().mockResolvedValue({ user: { id: "u1" }, signedInAt: 5000 })
  renew.mockReset().mockResolvedValue(null)
  signOutElsewhere.mockReset().mockResolvedValue({ accessToken: "new", refreshToken: "of no use here", user: {} })
})

it("signs out every device, and gives this browser a new cookie", async () => {
  const input = { password: "the old one", newPassword: "a better one", keep: "https://push/me" }
  expect(await post(input)).toEqual([200, { success: true }]) // and no token, which a script could read
  expect(signOutElsewhere).toHaveBeenCalledWith("u1", input, 5000)
  expect(renew).toHaveBeenCalledWith({ renewed: "new" })
})

it("needs a session", async () => {
  for (const session of [null, { user: {} }]) {
    auth.mockResolvedValue(session)
    expect(await post()).toEqual([401, { error: "Unauthorized" }])
  }
  expect(signOutElsewhere).not.toHaveBeenCalled()
})

it.each([
  ["a wrong password", unauthorized("Invalid password"), 401, "Invalid password"],
  ["too many tries", tooManyRequests(60), 429, "Too many attempts. Try again later."],
  ["a new password that is too short", new ZodError([]), 400, "A password has at least 6 characters."],
  ["a database that is down", new Error("connect ECONNREFUSED"), 500, "Could not change that. Try again."],
])("says what is wrong, and leaves the cookie as it is: %s", async (_, wrong, status, error) => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  signOutElsewhere.mockRejectedValue(wrong)
  expect(await post()).toEqual([status, { error }])
  expect(renew).not.toHaveBeenCalled()
})
