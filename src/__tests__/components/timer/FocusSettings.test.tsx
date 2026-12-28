/** How long sessions are, and how much focus is enough for a day. */
import { act, fireEvent, render, screen } from "@testing-library/react"
import FocusGoal from "@/components/timer/FocusGoal"
import FocusSettingsForm from "@/components/timer/FocusSettingsForm"
import PomodoroTimer from "@/components/timer/PomodoroTimer"
import { startSession } from "@/app/actions/sessions"
import { saveFocusSettings } from "@/app/actions/settings"
import { FOCUS_DEFAULTS } from "@/lib/focusSettings"

jest.mock("@/app/actions/settings", () => ({ saveFocusSettings: jest.fn() }))
jest.mock("@/app/actions/sessions", () => ({ startSession: jest.fn(), completeSession: jest.fn(), cancelSession: jest.fn() }))
jest.mock("@/app/actions/tasks", () => ({ getTasks: jest.fn().mockResolvedValue([]) }))

const save = saveFocusSettings as jest.Mock
const start = startSession as jest.Mock
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
const type = (label: string, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } })

beforeEach(() => {
  jest.useFakeTimers({ now: new Date("2026-12-28T09:00:00Z") })
  jest.clearAllMocks()
  localStorage.clear()
  save.mockResolvedValue({ success: true })
  start.mockResolvedValue({ success: true, session: { id: "s1" } })
})
afterEach(() => jest.useRealTimers())

describe("the form", () => {
  it("saves what was changed, and only that", async () => {
    render(<FocusSettingsForm settings={FOCUS_DEFAULTS} />)
    type("Focus", "50")
    await wait(1000)
    expect(save.mock.calls).toEqual([[{ focusMin: 50 }]])
    expect(screen.getByRole("status")).toHaveTextContent("Saved")
  })

  it.each(["", "0", "241", "2.5", "-5"])("does not save %j, and says what it can be", async (text) => {
    const onChange = jest.fn()
    render(<FocusSettingsForm settings={FOCUS_DEFAULTS} onChange={onChange} />)
    type("Focus", text)
    await wait(1000)
    expect(save).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Focus")).toBeInvalid()
    expect(screen.getByText("1 to 240 minutes")).toBeInTheDocument()
    expect(screen.queryByText("Saved")).not.toBeInTheDocument()
  })

  it("takes an empty goal for no goal, and says how long one is", async () => {
    render(<FocusSettingsForm settings={{ ...FOCUS_DEFAULTS, focusGoalMin: 120 }} />)
    expect(screen.getByText("minutes, or 2h")).toBeInTheDocument()
    type("Focus in a day", "")
    await wait(1000)
    expect(save.mock.calls).toEqual([[{ focusGoalMin: null }]])
    expect(screen.getByLabelText("Focus in a day")).toBeValid()
  })

  it("says so when it could not be saved, and tries again", async () => {
    save.mockResolvedValueOnce({ error: "Failed to save" })
    render(<FocusSettingsForm settings={FOCUS_DEFAULTS} />)
    type("Long break", "20")
    await wait(1000)
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved. Failed to save")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await wait(0)
    expect(save).toHaveBeenLastCalledWith({ longBreakMin: 20 })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })
})

describe("the timer", () => {
  const clock = () => screen.getByText(/^\d+:\d\d$/).textContent
  const mine = { focusMin: 50, shortBreakMin: 10, longBreakMin: 30, focusGoalMin: null }
  const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })))

  it("runs for as long as was set", async () => {
    render(<PomodoroTimer userId="u1" settings={mine} />)
    expect(clock()).toBe("50:00")
    await click("Short Break")
    expect(clock()).toBe("10:00")
    await click("Focus")
    await click("Start")
    expect(start).toHaveBeenCalledWith(null, "pomodoro", 50 * 60)
    await wait(60_000)
    expect(clock()).toBe("49:00")
  })

  it("can be set right there, but not for the session under way", async () => {
    render(<PomodoroTimer userId="u1" settings={mine} />)
    await wait(0)
    await click("Lengths and goal")
    type("Focus", "45")
    expect(clock()).toBe("45:00")
    await click("Start")
    type("Focus", "90")
    await wait(1000)
    expect(clock()).toBe("44:59")
    expect(JSON.parse(localStorage.getItem("focus-timer:u1")!).length).toBe(45)
  })

  it("goes on with one that was started before there was a choice", async () => {
    localStorage.setItem(
      "focus-timer:u1",
      JSON.stringify({ sessionId: "s0", type: "pomodoro", task: null, endsAt: null, left: 12.5 * 60_000 }),
    )
    const { container } = render(<PomodoroTimer userId="u1" settings={mine} />)
    await wait(0)
    expect(clock()).toBe("12:30")
    const ring = container.querySelectorAll("circle")[1]
    // Half of 25 minutes, not a quarter of 50.
    expect(Number(ring.getAttribute("stroke-dashoffset")) / Number(ring.getAttribute("stroke-dasharray"))).toBeCloseTo(0.5)
  })
})

describe("how far the day is", () => {
  it.each([
    [0, null, ""],
    [50, null, "50m of focus today"],
    [0, 120, "0m of 2h focus today, 2h to go"],
    [50, 120, "50m of 2h focus today, 1h 10m to go"],
    [120, 120, "2h of focus today. That is your goal."],
    [135, 120, "2h 15m of focus today. That is your goal."],
  ])("after %s minutes with a goal of %s", (done, goal, said) => {
    const { container } = render(<FocusGoal done={done} goal={goal} />)
    expect(container).toHaveTextContent(said)
    if (!said) expect(container).toBeEmptyDOMElement()
  })
})
