import { act, renderHook } from "@testing-library/react"
import { useTaskChanges } from "@/hooks/useTaskChanges"
import type { Task } from "@/types/task"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))

const task = (id: string, given: Partial<Task> = {}): Task => ({ id, title: id, status: "todo", priority: "none", ...given })
const done = { status: "completed" }

const say = jest.fn()
beforeEach(() => jest.clearAllMocks())

function open(first: Task[]) {
  const { result, rerender } = renderHook(({ rows }) => useTaskChanges(rows, say), { initialProps: { rows: first } })
  return {
    shown: () => result.current.tasks.map((t) => `${t.id} ${t.status}`),
    /** New rows from the server. */
    receive: (rows: Task[]) => rerender({ rows }),
    /** Ask for a change; what is returned lets the server answer. */
    ask: (patches: Parameters<typeof result.current.change>[0]) => {
      let answer!: (res: { error?: string }) => void
      let fail!: (reason: unknown) => void
      const asked = new Promise<{ error?: string }>((resolve, reject) => ([answer, fail] = [resolve, reject]))
      act(() => void result.current.change(patches, asked))
      return {
        takes: () => act(async () => answer({})),
        refuses: () => act(async () => answer({ error: "Task not found" })),
        isGone: () => act(async () => fail(new TypeError("Failed to fetch"))),
      }
    },
  }
}

it("shows a change at once, and until the rows of the server have it", async () => {
  const page = open([task("a"), task("b")])
  const server = page.ask({ a: done })
  expect(page.shown()).toEqual(["a completed", "b todo"])
  await server.takes()
  expect(page.shown()).toEqual(["a completed", "b todo"])
  expect(mockRefresh).toHaveBeenCalledTimes(1)

  // From here on the server is right, whatever it says.
  page.receive([task("a", { status: "wont-do" }), task("b")])
  expect(page.shown()).toEqual(["a wont-do", "b todo"])
})

it("keeps the second of two changes when the rows only have the first", async () => {
  const page = open([task("a"), task("b")])
  const first = page.ask({ a: done })
  const second = page.ask({ b: done })
  await first.takes()
  page.receive([task("a", done), task("b")])
  expect(page.shown()).toEqual(["a completed", "b completed"])
  await second.refuses()
  expect(page.shown()).toEqual(["a completed", "b todo"])
})

it("takes a task away, and puts one back that the rows do not have", async () => {
  const page = open([task("a"), task("b")])
  await page.ask({ a: null }).takes()
  expect(page.shown()).toEqual(["b todo"])
  page.receive([task("b")])
  page.ask({ a: task("a", { status: "in-progress" }) })
  expect(page.shown()).toEqual(["b todo", "a in-progress"])
})

it("is not confused by the answer to a change that was overtaken by another of the same task", async () => {
  const page = open([task("a")])
  const finish = page.ask({ a: done })
  const undo = page.ask({ a: { status: "todo" } })
  await finish.refuses()
  page.receive([task("a", done)])
  expect(page.shown()).toEqual(["a todo"])
  await undo.takes()
  expect(page.shown()).toEqual(["a todo"])
})

it("goes back and says why when it is refused, and asks how things are", async () => {
  const page = open([task("a")])
  await page.ask({ a: done }).refuses()
  expect(page.shown()).toEqual(["a todo"])
  expect(say).toHaveBeenCalledWith("Task not found")
  expect(mockRefresh).toHaveBeenCalledTimes(1)
})

it("asks for nothing more when the server is out of reach", async () => {
  const page = open([task("a")])
  await page.ask({ a: done }).isGone()
  expect(page.shown()).toEqual(["a todo"])
  expect(say).toHaveBeenCalledWith(expect.stringMatching(/couldn't reach the server/i))
  expect(mockRefresh).not.toHaveBeenCalled()
})
