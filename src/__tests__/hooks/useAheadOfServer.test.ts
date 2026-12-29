import { act, renderHook } from "@testing-library/react"
import { useAheadOfServer } from "@/hooks/useAheadOfServer"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))

beforeEach(() => {
  jest.clearAllMocks()
  window.alert = jest.fn()
})

const rows = ["a"] // the same ones every time, as from a page that was drawn once

/** Rows in which "a" was changed to "A", after the server had sent new ones. */
async function changed() {
  const { result, rerender } = renderHook(({ rows }) => useAheadOfServer(rows), {
    initialProps: { rows: ["a"] },
  })
  rerender({ rows: ["a", "b"] })
  const [shown, setRows] = result.current
  expect(shown).toEqual(["a", "b"])
  act(() => setRows((rows) => rows.map((r) => (r === "a" ? "A" : r))))
  expect(result.current[0]).toEqual(["A", "b"])
  /** The answer of the server to it. */
  const settle = async (answer: Promise<{ error?: string }>, options?: { refresh: boolean }) => {
    let went: boolean | undefined
    await act(async () => {
      went = await result.current[2](answer, options)
    })
    return went
  }
  return { result, settle }
}

it("keeps a change that the server took, and asks for what became of it", async () => {
  const { result, settle } = await changed()
  expect(await settle(Promise.resolve({}))).toBe(true)
  expect(result.current[0]).toEqual(["A", "b"])
  expect(mockRefresh).toHaveBeenCalledTimes(1)
})

it("does not ask when there is nothing more to learn", async () => {
  const { settle } = await changed()
  expect(await settle(Promise.resolve({}), { refresh: false })).toBe(true)
  expect(mockRefresh).not.toHaveBeenCalled()
})

it("goes back to the latest rows of the server when it refuses", async () => {
  const { result, settle } = await changed()
  expect(await settle(Promise.resolve({ error: "Task not found" }), { refresh: false })).toBe(false)
  expect(result.current[0]).toEqual(["a", "b"])
  expect(window.alert).toHaveBeenCalledWith("Task not found")
  expect(mockRefresh).toHaveBeenCalledTimes(1)
})

it("goes back without asking for anything when the server is out of reach", async () => {
  const { result, settle } = await changed()
  expect(await settle(Promise.reject(new TypeError("Failed to fetch")))).toBe(false)
  expect(result.current[0]).toEqual(["a", "b"])
  expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(/couldn't reach the server/i))
  expect(mockRefresh).not.toHaveBeenCalled()
})

it("tells the page instead, where that has a place for it", async () => {
  const say = jest.fn()
  const { result } = renderHook(() => useAheadOfServer(rows, say))
  await act(async () => {
    await result.current[2](Promise.resolve({ error: "Task not found" }))
  })
  expect(say).toHaveBeenCalledWith("Task not found")
  expect(window.alert).not.toHaveBeenCalled()
})
