/** What the pages of a demo send, on its way through the middleware. */
jest.mock("@/lib/auth", () => ({ auth: (handler: unknown) => handler }))
jest.mock("next/server", () => ({
  NextResponse: class {
    status: number
    constructor(_: unknown, init: { status: number }) {
      this.status = init.status
    }
  },
}))

import { setDemo } from "@/lib/demo"
import middleware from "@/middleware"

const send = async (method: string, bytes?: number) =>
  (
    await (middleware as unknown as (req: unknown) => Promise<{ status: number }> | undefined)({
      method, nextUrl: new URL("http://x/today"), url: "http://x/today", auth: { user: { id: "u1" } }, body: null,
      headers: new Headers(bytes === undefined ? {} : { "content-length": String(bytes) }),
    })
  )?.status

afterEach(() => setDemo(false))

it("stops what is too large, and lets through what is not", async () => {
  setDemo(true)
  expect([await send("POST", 300), await send("POST", 11_000), await send("GET")]).toEqual([undefined, 413, undefined])
})

it("stops one that changes too much", async () => {
  setDemo(true)
  for (let i = 0; i < 1000; i++) await send("POST", 40)
  expect([await send("POST", 40), await send("GET")]).toEqual([429, undefined])
})

it("has no such limits on any other server", async () => {
  expect([await send("POST", 900_000), await send("POST")]).toEqual([undefined, undefined])
})
