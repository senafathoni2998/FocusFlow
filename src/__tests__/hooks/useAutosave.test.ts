import { act, renderHook, waitFor } from "@testing-library/react"
import { useAutosave } from "@/hooks/useAutosave"
import { useNote } from "@/lib/note"

type Values = { title: string; tags: string[] }
type Answer = { error?: string }

let save: jest.Mock<Promise<Answer>, [Partial<Values>]>
beforeEach(() => {
  jest.useFakeTimers()
  save = jest.fn().mockResolvedValue({})
})
afterEach(() => jest.useRealTimers())

const start: Values = { title: "Call", tags: ["home"] }
const open = () => {
  const { result, rerender, unmount } = renderHook((values: Values) => useAutosave(values, save), { initialProps: start })
  return { now: () => result.current, set: (values: Partial<Values>) => rerender({ ...start, ...values }), unmount }
}
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))

it("saves what is different, a moment after the last change, and nothing else", async () => {
  const form = open()
  expect(form.now().state).toBe("saved")
  form.set({ title: "Call A" })
  await wait(500)
  form.set({ title: "Call Ann" })
  await wait(500)
  expect(save).not.toHaveBeenCalled()
  await wait(500)
  expect(save.mock.calls).toEqual([[{ title: "Call Ann" }]])
  expect(form.now().state).toBe("saved")
  await wait(5000)
  expect(save).toHaveBeenCalledTimes(1)
})

it("does not save what was changed back", async () => {
  const form = open()
  form.set({ tags: ["home", "x"] })
  form.set({ tags: ["home"] })
  await wait(5000)
  expect(save).not.toHaveBeenCalled()
  expect(form.now().state).toBe("saved")
})

it("saves one after the other, with what was changed meanwhile", async () => {
  let answer!: (a: Answer) => void
  save.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
  const form = open()
  form.set({ title: "A" })
  await wait(1000)
  form.set({ title: "AB" })
  await wait(1000)
  expect(save).toHaveBeenCalledTimes(1)
  await act(async () => answer({}))
  expect(save.mock.calls).toEqual([[{ title: "A" }], [{ title: "AB" }]])
})

it("says why it could not, keeps what was typed, and tries again with the next change", async () => {
  save.mockResolvedValueOnce({ error: "A tag can have at most 50 characters." })
  const form = open()
  form.set({ tags: ["x"] })
  await wait(1000)
  expect(form.now()).toMatchObject({ state: "failed", error: "A tag can have at most 50 characters." })
  form.set({ tags: ["x"], title: "Call Ann" })
  await wait(1000)
  expect(save).toHaveBeenLastCalledWith({ tags: ["x"], title: "Call Ann" })
  expect(form.now()).toMatchObject({ state: "saved", error: "" })
})

it("can be told to save at once, and says whether that went well", async () => {
  const form = open()
  form.set({ title: "Call Ann" })
  await act(async () => expect(await form.now().flush()).toBe(true))
  expect(save).toHaveBeenCalledTimes(1)
  save.mockResolvedValueOnce({ error: "Task not found" })
  form.set({ title: "Call Bob" })
  await act(async () => expect(await form.now().flush()).toBe(false))
})

it("saves what is left when it goes from the page", async () => {
  const form = open()
  form.set({ title: "Call Ann" })
  form.unmount()
  expect(save).toHaveBeenCalledWith({ title: "Call Ann" })
})

it("does so after the one that is on its way, and says when it fails", async () => {
  let answer!: (a: Answer) => void
  save.mockReturnValueOnce(new Promise((resolve) => (answer = resolve))).mockResolvedValueOnce({ error: "Task not found" })
  const form = open()
  form.set({ title: "A" })
  await wait(1000)
  form.set({ title: "AB" })
  form.unmount()
  expect(save).toHaveBeenCalledTimes(1)
  await act(async () => answer({}))
  expect(save).toHaveBeenLastCalledWith({ title: "AB" })
  await waitFor(() => expect(renderHook(useNote).result.current?.text).toBe("Your last change was not saved. Task not found"))
})

it("tries again when the connection is back", async () => {
  save.mockRejectedValueOnce(new TypeError("Failed to fetch"))
  const form = open()
  form.set({ title: "Call Ann" })
  await wait(1000)
  expect(form.now().state).toBe("failed")
  await act(async () => void window.dispatchEvent(new Event("online")))
  expect(form.now().state).toBe("saved")
})

/** Whether the browser asks before it closes the tab. */
const leave = () => {
  const e = new Event("beforeunload", { cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
}

it("asks before the tab is closed with something unsaved", async () => {
  const form = open()
  expect(leave()).toBe(false)
  form.set({ title: "Call Ann" })
  expect(leave()).toBe(true)
  await wait(1000)
  expect(leave()).toBe(false)
})

it("asks as well when the page with the form was left already, until all of it has an answer", async () => {
  const answers: ((a: Answer) => void)[] = []
  save.mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
  const first = open()
  first.set({ title: "Call Ann" })
  first.unmount()
  expect(leave()).toBe(true)
  await act(async () => answers[0]({}))
  expect(leave()).toBe(false)

  const second = open()
  second.set({ title: "A" })
  await wait(1000)
  second.set({ title: "AB" })
  second.unmount()
  await act(async () => answers[1]({}))
  expect(save).toHaveBeenLastCalledWith({ title: "AB" })
  expect(leave()).toBe(true)
  await act(async () => answers[2]({ error: "Task not found" }))
  expect(leave()).toBe(false) // it has said so, and there is nothing left that could be done
})
