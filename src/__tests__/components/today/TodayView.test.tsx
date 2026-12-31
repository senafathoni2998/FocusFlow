import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import TodayView from "@/components/today/TodayView"
import NoteBar from "@/components/ui/NoteBar"
import { showNote } from "@/lib/note"
import { listenToTaskUpdates } from "@/lib/taskEvents"
import type { Habit } from "@/types/habit"
import type { Task } from "@/types/task"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))
jest.mock("@/app/actions/tasks", () => ({
  completeTask: jest.fn(),
  createTask: jest.fn(),
  moveTasks: jest.fn(),
  undoCompleteTask: jest.fn(),
  updateTask: jest.fn(),
}))
jest.mock("@/app/actions/habits", () => ({ checkInHabit: jest.fn() }))
const actions = jest.requireMock("@/app/actions/tasks") as Record<string, jest.Mock>
const { checkInHabit } = jest.requireMock("@/app/actions/habits") as { checkInHabit: jest.Mock }

const DAY = "2026-12-28" // a Monday
let made = 0
const task = (title: string, given: Partial<Task> = {}): Task => ({
  id: title, title, status: "todo", priority: "none", order: (made += 10), dueDate: `${DAY}T00:00`, ...given,
})
const habit = (name: string, given: Partial<Habit> = {}): Habit => ({
  id: name, name, icon: "💧", color: "primary", frequencyType: "daily", weekdays: [], weeklyTarget: 1,
  goalType: "achieve", archived: false, checkIns: [], createdAt: "2026-12-01T00:00:00.000Z", ...given,
})

const report = task("Write report", { status: "in-progress", timeEstimateMin: 90, listId: "work", priority: "high" })
const call = task("Call home", { timeEstimateMin: 45 })
const rent = task("Pay rent", { dueDate: "2026-12-25T00:00" })
const plants = task("Water the plants", { dueDate: "2026-12-26T00:00" })

let user: ReturnType<typeof userEvent.setup>
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 28, 14) })
  user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime })
  mockRefresh.mockReset()
  act(() => showNote(null))
  checkInHabit.mockReset().mockResolvedValue({ success: true })
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue({ success: true })
})
afterEach(() => jest.useRealTimers())

const open = (tasks: Task[], habits: Habit[] = []) =>
  render(
    <>
      <TodayView day={DAY} tasks={tasks} lists={[{ id: "work", name: "Work" }] as any} habits={habits} focus={{ done: 50, goal: 120 }} toDecide={2} />
      <NoteBar />
    </>,
  )
const section = (name: RegExp) => screen.getByRole("region", { name })
const shownIn = (name: RegExp) =>
  within(section(name)).queryAllByRole("listitem").map((row) => within(row).getAllByRole("button")[1].textContent)
const finish = (title: string) => user.click(screen.getByRole("button", { name: `Finish ${title}` }))
const undo = () => user.click(screen.getByRole("button", { name: "Undo" }))
const note = () => screen.getByRole("status").textContent

it("has an open task ask how it is now, and a refused Undo is offered again", async () => {
  const told = jest.fn()
  const stop = listenToTaskUpdates(told)
  open([call])
  await finish("Call home")
  await waitFor(() => expect(told).toHaveBeenCalledTimes(1))
  actions.updateTask.mockResolvedValueOnce({ error: "Failed to update task" })
  await undo()
  expect(await screen.findByRole("alert")).toHaveTextContent("Failed to update task")
  await user.click(screen.getByRole("button", { name: "Try again" }))
  expect(actions.updateTask).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
  stop()
})

describe("what there is", () => {
  it("says what day it is, what is late, what is due and how long that takes", () => {
    open([report, call, rent, plants])
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Monday, December 28")
    expect(screen.getByText("4 tasks, 2h 15m planned")).toBeInTheDocument()
    expect(screen.getByText("50m of 2h focus today, 1h 10m to go")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "2 tasks need a decision" })).toHaveAttribute("href", "/dashboard#decide")
    expect(shownIn(/^Overdue/)).toEqual(["Pay rent", "Water the plants"])
    expect(shownIn(/^Today/)).toEqual(["Write report", "Call home"])

    const [late] = within(section(/^Overdue/)).getAllByRole("listitem")
    expect(late).toHaveTextContent("Fri, Dec 25")
    const [first] = within(section(/^Today/)).getAllByRole("listitem")
    expect(first).toHaveTextContent("1h 30m")
    expect(first).toHaveTextContent("Work")
    expect(first).toHaveTextContent("High priority")
    expect(first).toHaveTextContent("In progress")
  })

  it("counts the steps of a task, and says that it repeats", () => {
    open([
      task("Trip", { recurrence: { freq: "yearly" } as any }),
      task("Book", { parentTaskId: "Trip", status: "completed" }),
      task("Pack", { parentTaskId: "Trip" }),
    ])
    const [row] = within(section(/^Today/)).getAllByRole("listitem")
    expect(row).toHaveTextContent("1/2 steps")
    expect(row).toHaveTextContent("Yearly")
    expect(screen.getByText("1 task")).toBeInTheDocument()
  })

  it("has no heading for what there is not, and says where to look when that is all", () => {
    open([])
    expect(screen.queryByRole("region", { name: /Overdue/ })).not.toBeInTheDocument()
    expect(screen.getByText("Nothing is due today.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /next 7 days/i })).toHaveAttribute("href", "/tasks?horizon=next7days")
  })

  it("goes on to the next day when it is left open", () => {
    open([call, task("Tomorrow's", { dueDate: "2026-12-29T00:00" })])
    expect(shownIn(/^Today/)).toEqual(["Call home"])
    act(() => jest.advanceTimersByTime(24 * 60 * 60_000))
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Tuesday, December 29")
    expect(shownIn(/^Overdue/)).toEqual(["Call home"])
    expect(shownIn(/^Today/)).toEqual(["Tomorrow's"])
    expect(mockRefresh).toHaveBeenCalled() // for the day after that
  })
})

describe("finishing a task", () => {
  it("moves it to what is done, and back with Undo", async () => {
    open([report, call])
    await finish("Write report")
    expect(shownIn(/^Today/)).toEqual(["Call home"])
    expect(actions.completeTask).toHaveBeenCalledWith("Write report", DAY)
    expect(note()).toContain("Finished “Write report”")
    expect(screen.getByRole("button", { name: "1 done today" })).toBeInTheDocument()

    await undo()
    expect(actions.updateTask).toHaveBeenCalledWith("Write report", { status: "in-progress" })
    expect(shownIn(/^Today/)).toEqual(["Write report", "Call home"])
    expect(note()).toBe("")
  })

  it("says when the next one of a series is due, and Undo takes that back", async () => {
    const before = { completedCount: 3 }
    actions.completeTask.mockResolvedValue({ success: true, recurred: true, before, next: "2027-01-04" })
    open([task("Team meeting", { recurrence: { freq: "weekly" } as any }), call])
    await finish("Team meeting")
    expect(shownIn(/^Today/)).toEqual(["Call home"])
    expect(screen.queryByRole("button", { name: /done today/ })).not.toBeInTheDocument()
    await waitFor(() => expect(note()).toContain("Finished “Team meeting”. Next: Mon, Jan 4"))

    await undo()
    expect(actions.undoCompleteTask).toHaveBeenCalledWith("Team meeting", before)
    expect(shownIn(/^Today/)).toEqual(["Call home", "Team meeting"])
  })

  it("puts it back and says why when that fails", async () => {
    actions.completeTask.mockResolvedValue({ error: "Task not found" })
    open([call])
    await finish("Call home")
    expect(await screen.findByRole("alert")).toHaveTextContent("Task not found")
    expect(shownIn(/^Today/)).toEqual(["Call home"])
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument()
    // It stays until it was read.
    act(() => jest.advanceTimersByTime(60_000))
    await user.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("goes on with the next task, for who has no mouse", async () => {
    open([report, call])
    screen.getByRole("button", { name: "Finish Write report" }).focus()
    await user.keyboard("{Enter}")
    expect(screen.getByRole("button", { name: "Finish Call home" })).toHaveFocus()
    await user.keyboard("{Enter}")
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus() // none left
    await user.keyboard("{Control>}z{/Control}")
    expect(actions.updateTask).toHaveBeenCalledWith("Call home", { status: "todo" })
  })

  it("finishes one task with a double click, and with a key that is held down", async () => {
    open([report, call])
    const first = screen.getByRole("button", { name: "Finish Write report" })
    fireEvent.click(first, { detail: 1 })
    fireEvent.click(screen.getByRole("button", { name: "Finish Call home" }), { detail: 2 })
    expect(shownIn(/^Today/)).toEqual(["Call home"])
    // Not prevented, the browser makes a click of it.
    expect(fireEvent.keyDown(screen.getByRole("button", { name: "Finish Call home" }), { key: "Enter", repeat: true })).toBe(false)
    await waitFor(() => expect(actions.completeTask).toHaveBeenCalledTimes(1))
  })

  it("can be taken back later from what is done", async () => {
    open([task("Sent the invoice", { status: "completed", completedAt: `${DAY}T09:12:00` })])
    expect(screen.queryByText("Sent the invoice")).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "1 done today" }))
    expect(screen.getByText("Sent the invoice")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Reopen Sent the invoice" }))
    expect(actions.updateTask).toHaveBeenCalledWith("Sent the invoice", { status: "todo" })
    expect(shownIn(/^Today/)).toEqual(["Sent the invoice"])
  })
})

describe("moving a task", () => {
  const openMenu = (title: string) => user.click(screen.getByRole("button", { name: `Move ${title}` }))
  const choices = () => within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent)

  it("offers the days that are not its own, and says which they are", async () => {
    open([call, rent])
    await openMenu("Call home")
    expect(choices()).toEqual(["TomorrowTue, Dec 29", "Next weekMon, Jan 4", "Pick a date…", "No date"])
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("menu")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Move Call home" })).toHaveFocus()
    await openMenu("Pay rent")
    expect(choices()[0]).toBe("TodayMon, Dec 28")
  })

  it("puts it on another day, and back with Undo", async () => {
    open([call, rent])
    await openMenu("Call home")
    await user.click(screen.getByRole("menuitem", { name: /Tomorrow/ }))
    expect(actions.moveTasks).toHaveBeenLastCalledWith([{ id: "Call home", to: "2026-12-29" }])
    expect(screen.queryByText("Call home")).not.toBeInTheDocument()
    expect(note()).toContain("Moved “Call home” to Tue, Dec 29")

    await undo()
    expect(actions.moveTasks).toHaveBeenLastCalledWith([{ id: "Call home", to: "2026-12-28" }])
    expect(shownIn(/^Today/)).toEqual(["Call home"])
  })

  it("takes any date, once it is complete", async () => {
    open([call])
    await openMenu("Call home")
    await user.click(screen.getByRole("menuitem", { name: /Pick a date/ }))
    const date = screen.getByLabelText("New date for Call home")
    expect(date).toHaveFocus()
    fireEvent.change(date, { target: { value: "0002-02-14" } }) // on the way to 2027
    await user.click(screen.getByRole("button", { name: "Move" })) // or mistyped
    fireEvent.change(date, { target: { value: "2027-02-14" } })
    expect(actions.moveTasks).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Move" }))
    expect(actions.moveTasks).toHaveBeenCalledWith([{ id: "Call home", to: "2027-02-14" }])
  })

  it("does nothing when the date stays the same", async () => {
    open([call])
    await openMenu("Call home")
    await user.click(screen.getByRole("menuitem", { name: /Pick a date/ }))
    await user.click(screen.getByRole("button", { name: "Move" }))
    expect(actions.moveTasks).not.toHaveBeenCalled()
    expect(note()).toBe("")
    expect(screen.getByRole("button", { name: "Move Call home" })).toHaveFocus()
  })

  it("offers to take the date away, but not of one that repeats: its days are the series", async () => {
    open([call, task("Team meeting", { recurrence: { freq: "weekly" } as any })])
    await openMenu("Team meeting")
    expect(choices()).toEqual(["TomorrowTue, Dec 29", "Next weekMon, Jan 4", "Pick a date…"])
  })

  it("can take the date away", async () => {
    open([call])
    await openMenu("Call home")
    await user.click(screen.getByRole("menuitem", { name: "No date" }))
    expect(actions.moveTasks).toHaveBeenCalledWith([{ id: "Call home", to: null }])
    expect(note()).toContain("“Call home” has no date now")
  })

  it("can be done with the keyboard", async () => {
    open([call])
    screen.getByRole("button", { name: "Move Call home" }).focus()
    await user.keyboard("{Enter}")
    expect(screen.getByRole("menuitem", { name: /Tomorrow/ })).toHaveFocus()
    await user.keyboard("{ArrowUp}")
    expect(screen.getByRole("menuitem", { name: "No date" })).toHaveFocus()
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}")
    expect(actions.moveTasks).toHaveBeenCalledWith([{ id: "Call home", to: "2027-01-04" }])
  })

  it("goes on with the next task when one that is overdue is put on today", async () => {
    open([rent, plants, call])
    screen.getByRole("button", { name: "Move Pay rent" }).focus()
    await user.keyboard("{Enter}{Enter}")
    expect(actions.moveTasks).toHaveBeenCalledWith([{ id: "Pay rent", to: DAY }])
    expect(screen.getByRole("button", { name: "Finish Water the plants" })).toHaveFocus()
  })

  it("moves all that is overdue to today, and Undo puts each back on its own day", async () => {
    open([rent, plants, call])
    await user.click(screen.getByRole("button", { name: "Move all to today" }))
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus() // the button went with the section
    expect(actions.moveTasks).toHaveBeenLastCalledWith([
      { id: "Pay rent", to: DAY },
      { id: "Water the plants", to: DAY },
    ])
    expect(screen.queryByRole("region", { name: /Overdue/ })).not.toBeInTheDocument()
    expect(shownIn(/^Today/)).toEqual(["Call home", "Pay rent", "Water the plants"])
    expect(note()).toContain("Moved 2 tasks to today")

    await undo()
    expect(actions.moveTasks).toHaveBeenLastCalledWith([
      { id: "Pay rent", to: "2026-12-25" },
      { id: "Water the plants", to: "2026-12-26" },
    ])
    expect(shownIn(/^Overdue/)).toEqual(["Pay rent", "Water the plants"])
  })
})

describe("the note with Undo", () => {
  it("is about the last thing that was done, whenever the server answers to the one before", async () => {
    let answer!: (res: unknown) => void
    actions.completeTask.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    open([task("Team meeting", { recurrence: { freq: "weekly" } as any }), call])
    await finish("Team meeting")
    await user.click(screen.getByRole("button", { name: "Move Call home" }))
    await user.click(screen.getByRole("menuitem", { name: /Tomorrow/ }))
    await act(async () => answer({ success: true, recurred: true, before: {}, next: "2027-01-04" }))
    expect(note()).toContain("Moved “Call home”")
  })

  it("is there as well when the last one of a series is finished", async () => {
    actions.completeTask.mockResolvedValue({ success: true, recurred: false })
    open([task("Last lesson", { recurrence: { freq: "weekly" } as any })])
    await finish("Last lesson")
    await waitFor(() => expect(note()).toContain("Finished “Last lesson”"))
    await undo()
    expect(actions.updateTask).toHaveBeenCalledWith("Last lesson", { status: "todo" })
  })

  it("goes after a while, but not from under the mouse", async () => {
    open([call, report])
    await finish("Call home")
    await user.hover(screen.getByRole("button", { name: "Undo" }))
    act(() => jest.advanceTimersByTime(20_000))
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument()
    await user.unhover(screen.getByRole("button", { name: "Undo" }))
    act(() => jest.advanceTimersByTime(9_000))
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument()
  })

  it("leaves Ctrl+Z to a field that is typed in", async () => {
    open([call, report])
    await finish("Call home")
    await user.type(screen.getByLabelText(/quick add/i), "Milk{Control>}z{/Control}")
    expect(actions.updateTask).not.toHaveBeenCalled()
  })
})

it("opens a task from its title", async () => {
  window.history.replaceState(null, "", "/today")
  open([call])
  await user.click(screen.getByRole("button", { name: "Call home" }))
  expect(window.location.search).toBe("?task=Call+home")
})

it("puts a task that is typed here on today", async () => {
  open([])
  await user.type(screen.getByLabelText(/quick add/i), "Buy milk{Enter}")
  await waitFor(() => expect(actions.createTask).toHaveBeenCalledWith(expect.objectContaining({ title: "Buy milk", dueDate: DAY })))
})

describe("habits", () => {
  it("has those of today, and ticks them off", async () => {
    open([], [
      habit("Read"),
      habit("Drink water", {
        goalType: "amount", targetAmount: 8, unit: "glasses", checkIns: [{ id: "c", date: `${DAY}T00:00:00.000Z`, amount: 5 }],
      }),
      habit("Football", { weekdays: [2, 4] }), // Tuesdays and Thursdays
      habit("Swim", { frequencyType: "weekly", weeklyTarget: 3 }),
    ])
    expect(within(section(/^Habits/)).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      expect.stringContaining("Read"),
      expect.stringMatching(/Drink water.*5\/8 glasses/),
      expect.stringMatching(/Swim.*0\/3 this week/),
    ])

    await user.click(screen.getByRole("button", { name: "Mark done today: Read" }))
    expect(checkInHabit).toHaveBeenCalledWith({ habitId: "Read", date: DAY, delta: 1 })
    expect(screen.getByRole("button", { name: "Undo today: Read" })).toBeInTheDocument()
  })

  it("says it on the page when that fails", async () => {
    checkInHabit.mockResolvedValue({ error: "Habit not found" })
    open([], [habit("Read")])
    await user.click(screen.getByRole("button", { name: "Mark done today: Read" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Habit not found")
    expect(screen.getByRole("button", { name: "Mark done today: Read" })).toBeInTheDocument()
  })
})
