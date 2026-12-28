import { answered } from "@/lib/answered"

jest.mock("next/navigation", () =>
  jest.requireActual("next/dist/client/components/unrecognized-action-error"),
)
const { UnrecognizedActionError } = jest.requireActual("next/dist/client/components/unrecognized-action-error")

it("is what the action answers", async () => {
  expect(await answered(Promise.resolve({ success: true }))).toEqual({ success: true })
})

it("is an error when there is no connection", async () => {
  expect(await answered(Promise.reject(new TypeError("Failed to fetch")))).toEqual({
    error: expect.stringMatching(/check your connection/i),
    unreachable: true,
    outdated: false,
  })
})

it("does not blame the connection when the server was updated since the page was opened", async () => {
  // The names of server actions change with every build.
  const res = await answered(Promise.reject(new UnrecognizedActionError("Server Action was not found")))
  expect(res).toEqual({ error: expect.stringMatching(/updated.*reload the page/i), unreachable: true, outdated: true })
})
