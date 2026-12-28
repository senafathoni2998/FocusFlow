/**
 * The focus timer as a whole: the page that starts it, and the bar that is on
 * every page and sees it through to the end.
 *
 * Only the server is replaced. What the browser keeps, and the clock, are what
 * these tests are about: the old timer counted ticks in one page's memory, so it
 * stood still in a background tab and was gone after a click on "Tasks".
 */

import { act, fireEvent, render, screen } from "@testing-library/react"
import FocusDock from "@/components/timer/FocusDock"
import PomodoroTimer from "@/components/timer/PomodoroTimer"
import { FOCUS_DEFAULTS } from "@/lib/focusSettings"
import { startSession, completeSession, cancelSession } from "@/app/actions/sessions"
import { getTasks } from "@/app/actions/tasks"
import { listenToTaskUpdates } from "@/lib/taskEvents"

jest.mock("@/app/actions/sessions", () => ({
  startSession: jest.fn(),
  completeSession: jest.fn(),
  cancelSession: jest.fn(),
}))
jest.mock("@/app/actions/settings", () => ({ saveFocusSettings: jest.fn() }))
jest.mock("@/app/actions/tasks", () => ({ getTasks: jest.fn() }))
const { UnrecognizedActionError } = jest.requireActual("next/dist/client/components/unrecognized-action-error")
let pathname = "/tasks"
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  usePathname: () => pathname,
}))

const start = startSession as jest.Mock
const complete = completeSession as jest.Mock
const cancel = cancelSession as jest.Mock
const tasks = getTasks as jest.Mock

const MIN = 60_000
const chime = jest.fn()

/**
 * The clock moves on; what is due runs. In steps, because React shows nothing new
 * until an act() is over, and what is shown next decides what is due next.
 */
async function wait(ms: number) {
  for (; ms > 0; ms -= 5_000) await wakeAfter(Math.min(ms, 5_000))
  await wakeAfter(0) // what the last step has shown can be due at once
}

/** A frozen tab wakes up: all that is due runs at once, before anything is drawn. */
const wakeAfter = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))

/** The clock moves on, but nothing runs: a throttled tab, or a closed lid. */
const sleep = (ms: number) => jest.setSystemTime(Date.now() + ms)

const click = (name: string | RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })))

const dock = () => screen.queryByRole("region", { name: "Focus timer" })
const time = () => screen.getByText(/^\d\d:\d\d$/).textContent

/** Load the timer page, bar included, and start a session. */
async function startFrom(task?: string) {
  pathname = "/timer"
  const page = render(
    <>
      <PomodoroTimer userId="u1" settings={FOCUS_DEFAULTS} />
      <FocusDock userId="u1" />
    </>,
  )
  await wait(0) // the task list
  if (task) fireEvent.change(screen.getByRole("combobox"), { target: { value: task } })
  await click("Start")
  return page
}

/** Go to another page: the timer page is gone, the bar is not. */
function open(path: string, page: { unmount: () => void }) {
  page.unmount()
  pathname = path
  return render(<FocusDock userId="u1" />)
}

/** What another tab does. This one is told by an event, and that can be late. */
function pauseElsewhere() {
  const key = "focus-timer:u1"
  const timer = JSON.parse(localStorage.getItem(key)!)
  localStorage.setItem(key, JSON.stringify({ ...timer, endsAt: null, left: 5 * MIN }))
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date("2026-12-27T09:00:00Z") })
  jest.resetAllMocks()
  localStorage.clear()
  tasks.mockResolvedValue([
    { id: "t1", title: "Write the report", status: "todo" },
    { id: "t2", title: "Call the bank", status: "todo" },
  ])
  let n = 0
  start.mockImplementation(async () => ({ success: true, session: { id: `s${++n}` } }))
  complete.mockResolvedValue({ success: true })
  cancel.mockResolvedValue({ success: true })
  const node = { connect: jest.fn(), gain: { setValueAtTime: jest.fn(), exponentialRampToValueAtTime: jest.fn() } }
  ;(window as any).AudioContext = jest.fn(() => ({
    currentTime: 0,
    destination: {},
    createGain: () => node,
    createOscillator: () => ({ connect: jest.fn(), frequency: {}, start: chime, stop: jest.fn() }),
  }))
})
afterEach(() => jest.useRealTimers())

describe("keeps time by the clock", () => {
  it("shows what is left after ten minutes in a tab that was not looked at", async () => {
    await startFrom()
    sleep(10 * MIN)
    await wait(1000)

    expect(time()).toBe("14:59")
  })

  it("counts down second by second", async () => {
    await startFrom()
    expect(time()).toBe("25:00")
    await wait(1000)
    expect(time()).toBe("24:59")
    await wait(1000)
    expect(time()).toBe("24:58")
  })

  it("stands still while paused", async () => {
    await startFrom()
    await wait(5 * MIN)
    await click("Pause")
    sleep(30 * MIN)
    await wait(1000)
    expect(time()).toBe("20:00")

    await click("Resume")
    await wait(1000)
    expect(time()).toBe("19:59")
  })
})

describe("goes on when the page does not", () => {
  it("is on the next page, with the task", async () => {
    const page = await startFrom("t1")
    await wait(MIN)
    open("/tasks", page)

    expect(dock()).toHaveTextContent("24:00")
    expect(dock()).toHaveTextContent("Write the report")
  })

  it("says when it ends, and what it is when that is not work on the task", async () => {
    const page = await startFrom("t1")
    window.confirm = jest.fn(() => true)
    const end = new Date(Date.now() + 5 * MIN)
    await click("Short Break")
    await click("Start")
    open("/tasks", page)

    expect(dock()).toHaveTextContent("Short Break")
    expect(dock()).not.toHaveTextContent("Write the report")
    const at = end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    expect(dock()).toHaveTextContent(`Ends at ${at}`)
    await click("Pause")
    expect(dock()).toHaveTextContent("Paused")
  })

  it("is there again on the timer page, instead of a Start button", async () => {
    const page = await startFrom("t1")
    const elsewhere = open("/tasks", page)
    await wait(MIN)
    elsewhere.unmount()
    pathname = "/timer"
    render(<PomodoroTimer userId="u1" settings={FOCUS_DEFAULTS} />)

    expect(time()).toBe("24:00")
    expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument()
    await wait(0)
    expect(screen.getByRole("combobox")).toHaveValue("t1")
  })

  it("keeps its task there, even one that was completed meanwhile", async () => {
    const page = await startFrom("t1")
    page.unmount()
    tasks.mockResolvedValue([{ id: "t2", title: "Call the bank", status: "todo" }])
    render(<PomodoroTimer userId="u1" settings={FOCUS_DEFAULTS} />)
    await wait(0)

    expect(screen.getByRole("combobox")).toHaveDisplayValue("Write the report")
  })

  it("can be paused and resumed from there", async () => {
    open("/tasks", await startFrom())
    await click("Pause")
    await wait(5 * MIN)
    expect(dock()).toHaveTextContent("25:00")
    await click("Resume")
    await wait(1000)
    expect(dock()).toHaveTextContent("24:59")
  })

  it("is not shown twice on the timer page", async () => {
    await startFrom()
    expect(dock()).not.toBeInTheDocument()
  })

  it("follows what is done in another tab", async () => {
    open("/tasks", await startFrom())
    pauseElsewhere()
    act(() => void window.dispatchEvent(new StorageEvent("storage")))

    expect(dock()).toHaveTextContent("Paused")
  })

  it("is nobody else's: another account in the same browser does not see it", async () => {
    const page = await startFrom("t1")
    page.unmount()
    pathname = "/tasks"
    render(<FocusDock userId="u2" />)
    await wait(30 * MIN)

    expect(dock()).not.toBeInTheDocument()
    expect(complete).not.toHaveBeenCalled()
  })
})

describe("one session at a time", () => {
  it("a double click on Start starts one", async () => {
    pathname = "/timer"
    render(<PomodoroTimer userId="u1" settings={FOCUS_DEFAULTS} />)
    const button = screen.getByRole("button", { name: "Start" })
    await act(async () => {
      fireEvent.click(button)
      fireEvent.click(button)
    })

    expect(start).toHaveBeenCalledTimes(1)
  })

  it("nor does pressing it again after a look at another page, with a slow server", async () => {
    pathname = "/timer"
    let answer = (_: object) => {}
    start.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const page = render(<PomodoroTimer userId="u1" settings={FOCUS_DEFAULTS} />)
    await click("Start")
    page.unmount()
    render(<PomodoroTimer userId="u1" settings={FOCUS_DEFAULTS} />)
    await click("Start")
    await act(async () => answer({ success: true, session: { id: "s1" } }))

    expect(start).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument()
  })

  it("says so when the server cannot be reached, and can try again", async () => {
    pathname = "/timer"
    render(<PomodoroTimer userId="u1" settings={FOCUS_DEFAULTS} />)
    start.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await click("Start")
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't reach the server/i)

    await click("Start")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument()
  })

  it("the task cannot be changed while paused: the time so far belongs to it", async () => {
    await startFrom("t1")
    await click("Pause")

    expect(screen.getByRole("combobox")).toBeDisabled()
  })

  it("asks before another kind of session replaces a paused one", async () => {
    await startFrom()
    await click("Pause")
    window.confirm = jest.fn(() => false)
    await click("Short Break")
    expect(window.confirm).toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()

    window.confirm = jest.fn(() => true)
    await click("Short Break")
    expect(cancel).toHaveBeenCalledWith("s1")
    expect(time()).toBe("05:00")
  })

  it("Reset ends it here even if the server cannot be told", async () => {
    await startFrom()
    cancel.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await click("Reset")

    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument()
  })
})

describe("at the end", () => {
  it("rings, tells the server once, and says so on whatever page is open", async () => {
    const heard = jest.fn()
    const stop = listenToTaskUpdates(heard)
    open("/tasks", await startFrom("t1"))
    await wait(25 * MIN)

    expect(chime).toHaveBeenCalledTimes(1)
    expect(complete.mock.calls).toEqual([["s1", "u1"]])
    expect(screen.getByRole("alert")).toHaveTextContent("Focus time is over")
    expect(heard).toHaveBeenCalledTimes(1) // the board shows time spent per task
    await wait(5 * MIN)
    expect(complete).toHaveBeenCalledTimes(1)
    stop()

    await click("Dismiss")
    expect(dock()).not.toBeInTheDocument()
  })

  it("leaves the timer page ready for the next one", async () => {
    await startFrom()
    await wait(25 * MIN)

    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument()
    expect(time()).toBe("25:00")
  })

  it("is not missed when it came while no page was open", async () => {
    const page = await startFrom()
    page.unmount()
    sleep(3 * 60 * MIN)
    pathname = "/tasks"
    render(<FocusDock userId="u1" />)
    await wait(0)

    expect(complete).toHaveBeenCalledWith("s1", "u1")
  })

  it("comes when a laptop wakes up, not when it has been awake for long enough", async () => {
    open("/tasks", await startFrom())
    await wait(5 * MIN)
    sleep(3 * 60 * MIN) // 20 minutes were left, and a timer does not run while it sleeps
    await wait(1000)

    expect(chime).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alert")).toHaveTextContent("Focus time is over")
  })

  it("does not come for a session that was paused in another tab", async () => {
    open("/tasks", await startFrom())
    await wait(24 * MIN)
    await wakeAfter(MIN) // over by what this tab knows, and about to say so
    pauseElsewhere()
    await wait(0)

    expect(chime).not.toHaveBeenCalled()
    expect(complete).not.toHaveBeenCalled()
    expect(dock()).toHaveTextContent("Paused")
  })

  it("is not brought up again by the next session", async () => {
    await startFrom()
    await wait(25 * MIN)
    await click("Start")
    await click("Reset")

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("leaves alone a session that was started while the last one was being saved", async () => {
    await startFrom()
    let answer = (_: object) => {}
    complete.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await wait(25 * MIN)
    window.confirm = jest.fn(() => true)
    await click("Reset")
    await click("Start")
    await act(async () => answer({ success: true }))

    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument()
  })

  it("rings in one tab, not in each", async () => {
    const page = await startFrom()
    page.unmount()
    pathname = "/tasks"
    render(<FocusDock userId="u1" />)
    render(<FocusDock userId="u1" />)
    await wait(25 * MIN)

    expect(chime).toHaveBeenCalledTimes(1)
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it("keeps trying when the server cannot be reached: a laptop wakes before its wifi does", async () => {
    complete.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    complete.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    open("/tasks", await startFrom())
    await wait(25 * MIN)
    expect(dock()).toHaveTextContent(/saving/i)
    await wait(10_000)
    expect(complete).toHaveBeenCalledTimes(1) // tries again, but does not hammer
    await wait(MIN)

    expect(complete).toHaveBeenCalledTimes(3)
    expect(chime).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alert")).toHaveTextContent("Focus time is over")
  })

  it("asks to load the page anew when that is what it takes, and is saved then", async () => {
    complete.mockRejectedValue(new UnrecognizedActionError("Server Action was not found"))
    const page = open("/tasks", await startFrom())
    await wait(25 * MIN)
    expect(dock()).toHaveTextContent("Reload the page to save it")
    expect(dock()).not.toHaveTextContent("Saving")

    complete.mockResolvedValue({ success: true })
    open("/tasks", page)
    await wait(MIN)
    expect(screen.getByRole("alert")).toHaveTextContent("Focus time is over")
  })

  it.each(["Reset", "Short Break"])("%s does not throw it away unasked while it waits to be saved", async (button) => {
    complete.mockRejectedValue(new TypeError("Failed to fetch"))
    await startFrom()
    await wait(25 * MIN)
    expect(screen.getByText(/saving/i)).toBeInTheDocument()

    window.confirm = jest.fn(() => false)
    await click(button)
    expect((window.confirm as jest.Mock).mock.calls).toEqual([[expect.stringMatching(/not saved yet/i)]])
    expect(cancel).not.toHaveBeenCalled()
    complete.mockResolvedValue({ success: true })
    await wait(MIN)
    expect(screen.getByRole("alert")).toHaveTextContent("Focus time is over")
  })

  it("keeps trying when the server is there but cannot do it now", async () => {
    // Its database is starting up, or somebody signed out in another tab.
    complete.mockResolvedValueOnce({ error: "Failed to complete session" })
    complete.mockResolvedValueOnce({ error: "Unauthorized" })
    open("/tasks", await startFrom())
    await wait(26 * MIN)

    expect(complete).toHaveBeenCalledTimes(3)
    expect(screen.getByRole("alert")).toHaveTextContent("Focus time is over")
  })

  it("says so when it can never be counted", async () => {
    complete.mockResolvedValue({ error: "Session is not running", final: true })
    open("/tasks", await startFrom())
    await wait(25 * MIN)

    expect(screen.getByRole("alert")).toHaveTextContent("Session is not running")
  })
})
