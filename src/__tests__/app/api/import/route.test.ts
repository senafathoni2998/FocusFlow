/**
 * @jest-environment node
 */
import { POST } from "@/app/api/import/route"
import { auth } from "@/lib/auth"
import { badRequest } from "@/lib/apiResponse"
import { importExport } from "@/lib/services/importService"

jest.mock("next/server", () => ({
  NextResponse: { json: (body: unknown, init?: { status?: number }) => ({ status: init?.status ?? 200, json: async () => body }) },
}))
jest.mock("@/lib/services/importService", () => ({ importExport: jest.fn() }))
const run = importExport as jest.Mock

const MB = 1024 * 1024
function post(parts: string[], headers: Record<string, string> = {}) {
  const body = new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(new TextEncoder().encode(part))
      controller.close()
    },
  })
  return POST({ headers: new Headers(headers), body } as unknown as Request)
}
const said = async (res: Response) => [res.status, await res.json()]

beforeEach(() => {
  run.mockReset().mockResolvedValue({ unreadable: 0 })
  ;(auth as jest.Mock).mockResolvedValue({ user: { id: "u1" } })
})

it("imports into the account of whoever is signed in", async () => {
  expect(await said(await post(['{"formatVersion"', ":1}"]))).toEqual([200, { unreadable: 0 }])
  expect(run).toHaveBeenCalledWith("u1", { formatVersion: 1 })
})

it("needs a session", async () => {
  for (const session of [null, { user: {} }]) {
    ;(auth as jest.Mock).mockResolvedValue(session)
    expect((await post(["{}"])).status).toBe(401)
  }
  expect(run).not.toHaveBeenCalled()
})

it("refuses more than 20 MB, whether that is said beforehand or not", async () => {
  const tooBig = [413, { error: "The file is larger than 20 MB." }]
  expect(await said(await post(["{}"], { "content-length": String(20 * MB + 1) }))).toEqual(tooBig)
  expect(await said(await post(Array(21).fill("x".repeat(MB))))).toEqual(tooBig)
  expect(run).not.toHaveBeenCalled()
  expect((await post([`"${"x".repeat(20 * MB - 2)}"`])).status).toBe(200)
})

it("says what is wrong with the file, and nothing of what is wrong inside", async () => {
  expect(await said(await post(["<html>"]))).toEqual([400, { error: "This is not a FocusFlow export." }])
  run.mockRejectedValue(badRequest("This is not a FocusFlow export."))
  expect(await said(await post(["{}"]))).toEqual([400, { error: "This is not a FocusFlow export." }])
  jest.spyOn(console, "error").mockImplementation(() => {})
  run.mockRejectedValue(new Error("connection to 10.0.0.1 refused"))
  expect(await said(await post(["{}"]))).toEqual([500, { error: "The import failed. Nothing was added." }])
})
