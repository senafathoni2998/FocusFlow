/**
 * public/sw.js, which no bundler sees: it is run here as the browser runs it, with the
 * few things that it knows of.
 */
import { readFileSync } from "fs"

const listeners: Record<string, (event: any) => void> = {}
const showNotification = jest.fn().mockResolvedValue(undefined)
const openWindow = jest.fn()
const fetched = jest.fn()
const self = {
  addEventListener: (name: string, run: (event: any) => void) => (listeners[name] = run),
  registration: { showNotification },
  clients: { matchAll: async () => [], openWindow },
}
new Function("self", "fetch", readFileSync("public/sw.js", "utf8"))(self, fetched)

/** Tell the worker, and wait for all that it says it is still doing. */
const send = async (name: string, event: object) => {
  const doing: Promise<unknown>[] = []
  listeners[name]({ ...event, waitUntil: (p: Promise<unknown>) => doing.push(p) })
  await Promise.all(doing)
}
const push = (data: object) => send("push", { data: { json: () => data } })
const click = (action: string) => {
  const [, { body, data }] = showNotification.mock.lastCall
  return send("notificationclick", { action, notification: { body, data, close: jest.fn() } })
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers({ now: new Date("2026-12-28T09:00:00Z") })
})
afterEach(() => jest.useRealTimers())

it("puts a reminder off for ten minutes without opening anything", async () => {
  await push({ type: "reminder", reminderId: "r1", taskId: "t1", title: "Call Ann" })
  expect(showNotification.mock.lastCall[1].actions).toEqual([{ action: "snooze", title: "In 10 minutes" }])
  fetched.mockResolvedValue({ ok: true })
  await click("snooze")
  const [url, asked] = fetched.mock.calls[0]
  expect([url, JSON.parse(asked.body)]).toEqual(["/api/reminders/snooze", { id: "r1", at: "2026-12-28T09:10:00.000Z" }])
  expect(showNotification).toHaveBeenCalledTimes(1)
  expect(openWindow).not.toHaveBeenCalled()
})

it.each([["refused", async () => ({ ok: false })], ["not heard", async () => { throw new TypeError("Failed to fetch") }]])(
  "says so when that was %s: it would never ring",
  async (_, answer) => {
    await push({ type: "reminder", reminderId: "r1", taskId: "t1", title: "Call Ann" })
    fetched.mockImplementation(answer)
    await click("snooze")
    expect(showNotification).toHaveBeenLastCalledWith("Couldn't put this off", { body: "Call Ann", data: { taskId: "t1" } })
  },
)

it("opens the task when it is pressed anywhere else, and a test has nothing to put off", async () => {
  await push({ type: "reminder", reminderId: "r1", taskId: "t1", title: "Call Ann" })
  await click("")
  expect(openWindow).toHaveBeenCalledWith("/today?task=t1")
  await push({ type: "test", title: "It works" })
  expect(showNotification.mock.lastCall[1].actions).toEqual([])
})
