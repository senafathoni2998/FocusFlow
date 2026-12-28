import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import UpcomingView from "@/components/upcoming/UpcomingView"
import NoteBar from "@/components/ui/NoteBar"
import { showNote } from "@/lib/note"
import type { WeekTask } from "@/lib/week"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))
jest.mock("@/app/actions/tasks", () => ({ createTask: jest.fn(), moveTasks: jest.fn() }))
jest.mock("@/app/actions/settings", () => ({ saveSettings: jest.fn() }))
// jsdom has no layout to drag over: a drop is what the page is told about it.
let mockDrop: (event: { active: { id: string }; over: { id: string } | null }) => void
jest.mock("@dnd-kit/core", () => ({
  DndContext: ({ children, onDragEnd }: any) => {
    mockDrop = onDragEnd
    return children
  },
  MouseSensor: jest.fn(),
  useSensor: jest.fn(),
  useSensors: jest.fn(() => []),
  useDroppable: () => ({ setNodeRef: jest.fn(), isOver: false }),
  useDraggable: () => ({ setNodeRef: jest.fn(), listeners: {}, transform: null, isDragging: false }),
}))
const { moveTasks } = jest.requireMock("@/app/actions/tasks") as { moveTasks: jest.Mock }
const { saveSettings } = jest.requireMock("@/app/actions/settings") as { saveSettings: jest.Mock }

const DAY = "2026-12-28" // a Monday
let made = 0
const task = (title: string, due: string | null, min: number | null = 60, given: Partial<WeekTask> = {}): WeekTask => ({
  id: title, title, status: "todo", priority: "none", order: (made += 10),
  dueDate: due && `${due}T00:00`, timeEstimateMin: min, ...given,
})

let user: ReturnType<typeof userEvent.setup>
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 28, 9) })
  user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime })
  window.history.replaceState(null, "", "/upcoming")
  act(() => showNote(null))
  moveTasks.mockReset().mockResolvedValue({ success: true })
  saveSettings.mockReset().mockResolvedValue({ success: true })
})
afterEach(() => jest.useRealTimers())

/** Two hours a day, Sunday off. */
const open = (tasks: WeekTask[], left = 120) =>
  render(
    <>
      <UpcomingView day={DAY} tasks={tasks} lists={[]} dayMinutes={[0, 120, 120, 120, 120, 120, 120]} leftToday={left} />
      <NoteBar />
    </>,
  )
const place = (name: RegExp | string) => screen.getByRole("region", { name })
const titlesIn = (name: RegExp | string) =>
  within(place(name)).queryAllByRole("listitem").map((line) => within(line).getAllByRole("button")[0].textContent)
const click = (name: string | RegExp) => user.click(screen.getByRole("button", { name }))
const drop = (id: string, over: string | null) => act(async () => mockDrop({ active: { id }, over: over ? { id: over } : null }))

describe("what the week holds", () => {
  it("has a place for each of the next seven days, and says how full it is", () => {
    open([task("Proposal", DAY, 90), task("Slides", DAY, 60), task("Taxes", "2026-12-29", 30), task("Read", "2027-01-03", 30)])
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Today Dec 28", "Tue Dec 29", "Wed Dec 30", "Thu Dec 31", "Fri Jan 1", "Sat Jan 2", "Sun Jan 3", "Without a day 0",
    ])
    expect(place("Today Dec 28")).toHaveTextContent("30m too much")
    expect(place("Tue Dec 29")).toHaveTextContent("30m of 2h")
    expect(place("Wed Dec 30")).toHaveTextContent("2h free")
    expect(place("Sun Jan 3")).toHaveTextContent("30m too much") // on a day off
    expect(screen.getByText("Dec 28 to Jan 3")).toBeInTheDocument()
  })

  it("says what is left of today, and when that is nothing", () => {
    const { unmount } = open([task("Proposal", DAY, 90)])
    expect(place(/^Today/)).toHaveTextContent("1h 30m of 2h left")
    unmount()
    open([], 0)
    expect(place(/^Today/)).toHaveTextContent("The day is over")
    expect(place(/^Sun/)).toHaveTextContent("Day off")
  })

  it("shows a late task today, with its date, and what repeats on each of its days", () => {
    open([
      task("Rent", "2026-12-25", null),
      task("Read", DAY, 30, { recurrence: { freq: "daily" }, later: ["2026-12-29", "2026-12-30"] }),
      task("Report", DAY, 90, { actualMin: 50 }),
    ])
    expect(titlesIn(/^Today/)).toEqual(["Rent", "Read", "Report"])
    const [rent, read, report] = within(place(/^Today/)).getAllByRole("listitem")
    expect(rent).toHaveTextContent("Fri, Dec 25")
    expect(rent).toHaveTextContent("No time yet")
    expect(read).toHaveTextContent("Daily")
    expect(report).toHaveTextContent("40m left")
    expect(titlesIn(/^Tue/)).toEqual(["Read"])
    expect(within(place(/^Tue/)).queryByRole("button", { name: "Move Read" })).not.toBeInTheDocument()
  })

  it("goes on to later weeks, as far as the repeating tasks are known", async () => {
    open([task("Late", "2026-12-20"), task("Party", "2027-01-05")])
    expect(screen.getByRole("button", { name: "Earlier" })).toBeDisabled()
    await click("Later")
    expect(screen.getByText("Jan 4 to Jan 10")).toBeInTheDocument()
    expect(titlesIn(/^Tue/)).toEqual(["Party"])
    expect(screen.queryByText("Late")).not.toBeInTheDocument()
    await click("Later")
    await click("Later")
    expect(screen.getByRole("button", { name: "Later" })).toBeDisabled()
  })

  it("opens a task from its title", async () => {
    open([task("Proposal", DAY)])
    await click("Proposal")
    expect(window.location.search).toBe("?task=Proposal")
  })
})

describe("moving", () => {
  it("puts a task where it is dropped, and back", async () => {
    open([task("Proposal", DAY)])
    await drop("Proposal", "2026-12-30")
    expect(titlesIn(/^Wed/)).toEqual(["Proposal"])
    expect(moveTasks).toHaveBeenLastCalledWith([{ id: "Proposal", to: "2026-12-30" }])
    expect(screen.getByRole("status")).toHaveTextContent("Moved “Proposal” to Wed, Dec 30")
    await click("Undo")
    expect(moveTasks).toHaveBeenLastCalledWith([{ id: "Proposal", to: DAY }])
    expect(titlesIn(/^Today/)).toEqual(["Proposal"])
  })

  it("does nothing for a drop beside it, or on the same day", async () => {
    open([task("Proposal", DAY)])
    await drop("Proposal", null)
    await drop("Proposal", DAY)
    expect(moveTasks).not.toHaveBeenCalled()
  })

  it("does the same from the menu, also for one without a day", async () => {
    open([task("Idea", null, 30)])
    await click("Move Idea")
    expect(screen.queryByRole("menuitem", { name: "No date" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("menuitem", { name: /^Tomorrow/ }))
    expect(titlesIn(/^Tue/)).toEqual(["Idea"])
    expect(titlesIn(/^Without/)).toEqual([])
    await click("Undo")
    expect(moveTasks).toHaveBeenLastCalledWith([{ id: "Idea", to: null }])
  })

  it("takes the day from a task, but not from one that repeats", async () => {
    open([task("Idea", DAY), task("Read", DAY, 30, { recurrence: { freq: "daily" }, later: [] })])
    await drop("Idea", "waiting")
    expect(moveTasks).toHaveBeenLastCalledWith([{ id: "Idea", to: null }])
    await drop("Read", "waiting")
    expect(moveTasks).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alert")).toHaveTextContent("A repeating task needs a date.")
  })

  it("puts it back when that could not be saved", async () => {
    moveTasks.mockResolvedValue({ error: "Failed to move" })
    open([task("Proposal", DAY)])
    await drop("Proposal", "2026-12-30")
    await waitFor(() => expect(titlesIn(/^Today/)).toEqual(["Proposal"]))
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to move")
  })
})

describe("arranging", () => {
  it("makes room, gives a day to what had none, and says what was where", async () => {
    open([task("Proposal", DAY, 90, { priority: "high" }), task("Slides", DAY, 60), task("Vendor", null, 30)])
    await click("Arrange")
    expect(moveTasks.mock.calls).toEqual([[[{ id: "Slides", to: "2026-12-29" }, { id: "Vendor", to: DAY }]]])
    expect(titlesIn(/^Today/)).toEqual(["Proposal", "Vendor"])
    expect(place(/^Tue/)).toHaveTextContent("was Mon, Dec 28")
    expect(place(/^Today/)).toHaveTextContent("had no day")
    expect(screen.getByRole("status")).toHaveTextContent("Moved 2 tasks")

    await click("Undo")
    expect(moveTasks).toHaveBeenLastCalledWith([{ id: "Slides", to: DAY }, { id: "Vendor", to: null }])
    expect(titlesIn(/^Without/)).toEqual(["Vendor"])
    expect(screen.queryByText(/^was /)).not.toBeInTheDocument()
  })

  it("is not taken for done by the second half of a double click", async () => {
    open([task("Proposal", DAY, 90), task("Slides", DAY, 60)])
    await user.dblClick(screen.getByRole("button", { name: "Arrange" }))
    expect(moveTasks).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument()
  })

  it.each([
    [[task("a", DAY, 60)], "Every day has room for what is on it."],
    [[task("b", null, null)], "A task without a day gets one once it says how long it takes."],
    [[task("c", DAY, 300, { priority: "high" })], "Nothing could be moved."],
  ])("says so when there is nothing to do", async (tasks, said) => {
    open(tasks)
    await click("Arrange")
    expect(moveTasks).not.toHaveBeenCalled()
    expect(screen.getByRole("status")).toHaveTextContent(said)
  })
})

describe("the hours of a day", () => {
  it("can be set for each day of the week, and count at once", async () => {
    open([task("Taxes", "2026-12-29", 120)])
    await click("Hours a day")
    const form = place("Hours a day")
    expect(within(form).getByLabelText("Sunday")).toHaveValue(0)
    fireEvent.change(within(form).getByLabelText("Tuesday"), { target: { value: "1.5" } })
    expect(place("Tue Dec 29")).toHaveTextContent("30m too much")
    await act(async () => void (await jest.advanceTimersByTimeAsync(1000)))
    expect(saveSettings.mock.calls).toEqual([[{ dayMinutes: [0, 120, 90, 120, 120, 120, 120] }]])
  })

  it("are not taken when no day has that many", async () => {
    open([])
    await click("Hours a day")
    fireEvent.change(screen.getByLabelText("Tuesday"), { target: { value: "25" } })
    expect(screen.getByText("0 to 24 hours")).toBeInTheDocument()
    await act(async () => void (await jest.advanceTimersByTimeAsync(1000)))
    expect(saveSettings).not.toHaveBeenCalled()
  })
})
