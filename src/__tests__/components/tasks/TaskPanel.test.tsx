import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { simply } from "@/lib/recurrence"
import TaskPanel from "@/components/tasks/TaskPanel"
import NoteBar from "@/components/ui/NoteBar"
import { showNote } from "@/lib/note"
import { openTask } from "@/lib/openTask"
import { dispatchTaskUpdate } from "@/lib/taskEvents"

// As Next does: useSearchParams follows what is pushed onto the history.
jest.mock("next/navigation", () => {
  const { useSyncExternalStore } = jest.requireActual("react")
  const readers = new Set<() => void>()
  for (const name of ["pushState", "replaceState"] as const) {
    const real = window.history[name].bind(window.history)
    window.history[name] = (...args) => (real(...args), readers.forEach((read) => read()))
  }
  window.addEventListener("popstate", () => readers.forEach((read) => read()))
  const subscribe = (read: () => void) => (readers.add(read), () => readers.delete(read))
  return {
    ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search, () => "")),
  }
})
jest.mock("react-markdown", () => ({ children }: { children: string }) => <p>{children}</p>)
jest.mock("remark-gfm", () => () => {})
jest.mock("@/app/actions/tasks", () => ({
  getTaskDetails: jest.fn(), updateTask: jest.fn(), createTask: jest.fn(), deleteTask: jest.fn(),
  completeTask: jest.fn(), undoCompleteTask: jest.fn(), restoreTask: jest.fn(),
}))
const actions = jest.requireMock("@/app/actions/tasks") as Record<string, jest.Mock>

const task = {
  id: "t1", title: "Buy milk", description: "", status: "todo", priority: "none", dueDate: "2027-01-08T00:00",
  tags: [{ id: "g1", name: "home" }], reminders: [{ id: "m1", triggerAt: "2027-01-05T09:00:00Z" }], recurrence: null,
}
const step = { ...task, id: "s1", title: "Find a bag", parentTaskId: "t1", tags: [], reminders: [] }
const loaded = { task, steps: [step], lists: [{ id: "l1", name: "Home" }], goals: [] }

let user: ReturnType<typeof userEvent.setup>
let wide: boolean
beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2027, 0, 4, 14) })
  user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime })
  for (const action of Object.values(actions)) action.mockReset().mockResolvedValue({ success: true })
  actions.getTaskDetails.mockResolvedValue(loaded)
  wide = true
  window.matchMedia = (() => ({ matches: wide, addEventListener() {}, removeEventListener() {} })) as never
  window.history.replaceState(null, "", "/today")
  global.fetch = jest.fn()
  act(() => showNote(null))
})
afterEach(() => jest.useRealTimers())

const pick = async (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

const page = () =>
  render(
    <>
      <button onClick={() => openTask("t1")}>Open it</button>
      <TaskPanel />
      <NoteBar />
    </>,
  )
const open = async () => {
  page()
  await user.click(screen.getByRole("button", { name: "Open it" }))
  await screen.findByLabelText("Title")
}
const panel = () => screen.queryByRole("complementary", { name: "Task details" })
const wait = (ms = 1000) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
const press = (name: string | RegExp) => user.click(screen.getByRole("button", { name }))

describe("a task that is opened", () => {
  it("has an address, and goes with Back or Escape, back to where it was opened", async () => {
    await open()
    expect(window.location.search).toBe("?task=t1")
    expect(panel()).toHaveFocus()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    expect(window.location.search).toBe("")
    expect(screen.getByRole("button", { name: "Open it" })).toHaveFocus()
  })

  it("is there from its address alone, and closing it stays on the page", async () => {
    window.history.replaceState(null, "", "/tasks?view=list&task=t1")
    page()
    await screen.findByLabelText("Title")
    await press("Close")
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    expect(window.location.pathname + window.location.search).toBe("/tasks?view=list")
  })

  it("leaves the page in reach beside it, and not on a phone", async () => {
    await open()
    expect(screen.getByRole("button", { name: "Open it" }).closest("[inert]")).toBeNull()
    await press("Close")
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    wide = false
    await press("Open it")
    await screen.findByLabelText("Title")
    expect(screen.getByText("Open it").closest("[inert]")).not.toBeNull()
  })

  it("says so when it is gone, or can't be reached, and can be asked for again", async () => {
    actions.getTaskDetails.mockResolvedValueOnce({ error: "This task is gone." })
    page()
    await press("Open it")
    expect(await screen.findByRole("alert")).toHaveTextContent("This task is gone.")
    await press("Try again")
    expect(await screen.findByLabelText("Title")).toHaveValue("Buy milk")
  })

  it("shows what was changed elsewhere, but not under the hands of its user", async () => {
    await open()
    actions.getTaskDetails.mockResolvedValue({ ...loaded, task: { ...task, title: "Buy oat milk" } })
    await user.click(screen.getByLabelText("Notes"))
    await act(async () => dispatchTaskUpdate("task-updated"))
    expect(screen.getByLabelText("Title")).toHaveValue("Buy milk")
    await user.click(screen.getByRole("button", { name: "Open it" }))
    await act(async () => dispatchTaskUpdate("task-updated"))
    expect(screen.getByLabelText("Title")).toHaveValue("Buy oat milk")
  })
})

describe("what is changed", () => {
  const cases: [string, () => Promise<unknown>, object][] = [
    ["the title", () => user.type(screen.getByLabelText("Title"), " now"), { title: "Buy milk now" }],
    ["the notes", () => user.type(screen.getByLabelText("Notes"), "2 l"), { description: "2 l" }],
    ["the priority", () => user.click(screen.getByLabelText("High")), { priority: "high" }],
    // Its reminder was three days before, at the same hour.
    ["the day", () => press("Tomorrow"), { dueDate: "2027-01-05", reminders: ["2027-01-02T09:00:00.000Z"] }],
    ["no day", () => press("No date"), { dueDate: "" }],
    ["the repeat", () => user.selectOptions(screen.getByLabelText("Repeat"), "weekly"), { recurrence: simply("weekly") }],
    ["the day it can start", () => pick("Not before", "2027-01-06"), { startDate: "2027-01-06" }],
    ["the list", () => user.selectOptions(screen.getByLabelText("List"), "l1"), { listId: "l1" }],
    ["the status", () => user.selectOptions(screen.getByLabelText("Status"), "wont-do"), { status: "wont-do" }],
    ["the time it takes", () => user.type(screen.getByLabelText("Time it takes"), "45"), { timeEstimateMin: 45 }],
    ["a reminder less", () => press(/remove reminder/i), { reminders: [] }],
  ]
  it.each(cases)("is saved by itself, and nothing else: %s", async (_, change, saved) => {
    await open()
    await change()
    expect(screen.getByText("Saving…")).toBeInTheDocument()
    await wait()
    expect(actions.updateTask.mock.calls).toEqual([["t1", saved]])
    expect(screen.getByText("Saved")).toBeInTheDocument()
  })

  it("starts on the day it is due when it is to start after that", async () => {
    await open()
    await pick("Not before", "2027-01-09")
    expect(screen.getByText("It can't start after it is due, so it starts on that day.")).toBeInTheDocument()
    await wait()
    expect(actions.updateTask).toHaveBeenCalledWith("t1", { startDate: "2027-01-08" })
    await pick("Not before", "2027-01-08")
    expect(screen.getByText("Until then it is left out of your tasks.")).toBeInTheDocument()
  })

  it("has its start again after a date that was only passed through: every digit makes another", async () => {
    actions.getTaskDetails.mockResolvedValue({ ...loaded, task: { ...task, dueDate: "2027-01-15T00:00", startDate: "2027-01-10T00:00" } })
    await open()
    await pick("Due", "2027-01-02")
    await wait()
    await pick("Due", "2027-01-20")
    await wait()
    const all = Object.assign({}, ...actions.updateTask.mock.calls.map(([, changed]) => changed))
    expect(all).toMatchObject({ dueDate: "2027-01-20", startDate: "2027-01-10" })
    expect(screen.getByLabelText("Not before")).toHaveValue("2027-01-10")
  })

  it("takes a reminder along by the time that it had before it was put off", async () => {
    const reminder = { id: "m1", triggerAt: "2027-01-08T09:10:00Z", snoozedFrom: "2027-01-08T09:00:00Z" }
    actions.getTaskDetails.mockResolvedValue({ ...loaded, task: { ...task, reminders: [reminder] } })
    await open()
    await pick("Due", "2027-01-09")
    await wait()
    expect(actions.updateTask).toHaveBeenCalledWith("t1", { dueDate: "2027-01-09", reminders: ["2027-01-09T09:00:00.000Z"] })
  })

  it("keeps its date while it repeats, and its date is one of its days", async () => {
    actions.getTaskDetails.mockResolvedValue({ ...loaded, task: { ...task, recurrence: { freq: "weekly", interval: 2, byWeekday: [5] } } })
    await open()
    expect(screen.getByLabelText("Every how many")).toHaveValue(2)
    expect(screen.queryByRole("button", { name: "No date" })).not.toBeInTheDocument()
    await pick("Due", "")
    expect(screen.getByText("A task that repeats needs a date.")).toBeInTheDocument()
    await wait()
    expect(actions.updateTask).not.toHaveBeenCalled()

    await pick("Due", "2027-01-08") // a Friday
    await press("Monday")
    await press("Friday")
    await wait()
    const all = Object.assign({}, ...actions.updateTask.mock.calls.map(([, changed]) => changed))
    expect(all).toEqual({
      recurrence: { ...simply("weekly"), interval: 2, byWeekday: [1] },
      dueDate: "2027-01-11",
      reminders: ["2027-01-08T09:00:00.000Z"], // three days before it, as it was
    })
  })

  it("is not saved half typed: a tag, a year", async () => {
    await open()
    await user.type(screen.getByLabelText("Tags"), ", wor")
    await wait()
    expect(actions.updateTask).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText("Tags"), "k{Enter}")
    await wait()
    expect(actions.updateTask).toHaveBeenLastCalledWith("t1", { tags: ["home", "work"] })
  })

  it("is all saved when it is closed at once, with what was typed but not added", async () => {
    await open()
    await user.type(screen.getByLabelText("Add a step"), "Ask the price")
    await user.type(screen.getByLabelText("Tags"), ", work")
    await user.type(screen.getByLabelText("Reminder time"), "2027-01-07T09:00")
    await user.keyboard("{Escape}")
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    expect(actions.createTask).toHaveBeenCalledWith({ title: "Ask the price", parentTaskId: "t1", listId: undefined })
    const all = Object.assign({}, ...actions.updateTask.mock.calls.map(([, changed]) => changed))
    expect(all).toEqual({
      tags: ["home", "work"],
      reminders: ["2027-01-05T09:00:00.000Z", new Date(2027, 0, 7, 9).toISOString()],
    })
  })

  it("is saved when it is left with Back, with a tag and a reminder that were only typed", async () => {
    await open()
    await user.type(screen.getByLabelText("Reminder time"), "2027-01-07T09:00")
    await user.type(screen.getByLabelText("Tags"), ", urgent")
    await act(async () => window.history.back())
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    await wait(0)
    const all = Object.assign({}, ...actions.updateTask.mock.calls.map(([, changed]) => changed))
    expect(all).toEqual({
      tags: ["home", "urgent"],
      reminders: ["2027-01-05T09:00:00.000Z", new Date(2027, 0, 7, 9).toISOString()],
    })
  })

  it("keeps the panel open when it could not be saved, and says why", async () => {
    actions.updateTask.mockResolvedValue({ error: "A tag can have at most 50 characters." })
    await open()
    await user.type(screen.getByLabelText("Tags"), ", x")
    await user.keyboard("{Escape}")
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved. A tag can have at most 50 characters.")
    expect(panel()).toBeInTheDocument()
    actions.updateTask.mockResolvedValue({ success: true })
    await press("Try again")
    expect(await screen.findByText("Saved")).toBeInTheDocument()
  })

  it("does not leave a task without a title", async () => {
    await open()
    await user.clear(screen.getByLabelText("Title"))
    await wait()
    expect(screen.getByText("A task needs a title.")).toBeInTheDocument()
    expect(actions.updateTask).not.toHaveBeenCalled()
  })

  it("adds a step that was typed when Back is pressed", async () => {
    await open()
    await user.type(screen.getByLabelText("Add a step"), "Ask the price")
    act(() => window.history.replaceState(null, "", "/today"))
    expect(actions.createTask).toHaveBeenCalledTimes(1)
  })

  it("has bold and italic in the notes", async () => {
    await open()
    const notes = screen.getByLabelText<HTMLTextAreaElement>("Notes")
    await user.type(notes, "milk")
    notes.setSelectionRange(0, 4)
    await user.keyboard("{Control>}b{/Control}")
    expect(notes).toHaveValue("**milk**")
  })

  it("shows notes as they are meant, with links that work, until they are to be changed", async () => {
    actions.getTaskDetails.mockResolvedValue({ ...loaded, task: { ...task, description: "See [the shop](https://shop.test)" } })
    await open()
    expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument()
    await user.click(screen.getByText(/shop\.test/))
    expect(screen.getByLabelText("Notes")).toHaveFocus()
    await user.type(screen.getByLabelText("Notes"), " now")
    await user.tab()
    expect(screen.queryByLabelText("Notes")).not.toBeInTheDocument()
    expect(screen.getByText(/shop\.test/)).toHaveTextContent("now")
  })
})

describe("while something else changes the task", () => {
  const elsewhere = () => act(async () => dispatchTaskUpdate("task-updated"))
  const away = () => act(async () => (document.activeElement as HTMLElement).blur())

  it("does not make a step of one that is half typed", async () => {
    await open()
    await user.type(screen.getByLabelText("Add a step"), "Call the ba")
    await away()
    await elsewhere()
    await pick("List", "l1") // nor when the task gets another list
    await wait()
    await elsewhere()
    expect(actions.createTask).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Add a step")).toHaveValue("Call the ba")
  })

  it("does not take away what is typed while it is asking", async () => {
    await open()
    let answer!: (now: object) => void
    actions.getTaskDetails.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await away()
    await elsewhere()
    await user.type(screen.getByLabelText("Title"), " and eggs")
    await act(async () => answer({ ...loaded, task: { ...task, priority: "high" } }))
    expect(screen.getByLabelText("Title")).toHaveValue("Buy milk and eggs")
    await wait()
    expect(actions.updateTask.mock.calls).toEqual([["t1", { title: "Buy milk and eggs" }]])

    // The rest of it is there as soon as nobody is at work in it, whatever was loaded in between.
    await act(async () => void (await user.click(screen.getByRole("checkbox", { name: "Find a bag" }))))
    actions.getTaskDetails.mockResolvedValue({ ...loaded, task: { ...task, title: "Buy milk and eggs", priority: "high" } })
    await away()
    await waitFor(() => expect(screen.getByLabelText("High")).toBeChecked())
  })
})

describe("while the page changes the task, the form keeps", () => {
  const elsewhere = async () => {
    await act(async () => (document.activeElement as HTMLElement).blur())
    await act(async () => dispatchTaskUpdate("task-updated"))
  }

  it("the steps that the AI came up with", async () => {
    await open()
    ;(global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ subtasks: ["Ask the price"] }) })
    await press("✨ Suggest")
    await screen.findByText("Ask the price")
    await elsewhere()
    expect(screen.getByText("Ask the price")).toBeInTheDocument()
  })

  it("what the AI is about to be asked", async () => {
    await open()
    await user.type(screen.getByLabelText("✨ Tell the AI what to change"), "Next friday")
    await elsewhere()
    expect(screen.getByLabelText("✨ Tell the AI what to change")).toHaveValue("Next friday")
  })
})

describe("what can't be saved", () => {
  it("can be left behind: the task may be gone", async () => {
    await open()
    actions.updateTask.mockResolvedValue({ error: "Task not found" })
    await user.type(screen.getByLabelText("Title"), "!")
    await user.type(screen.getByLabelText("Add a step"), "Ask")
    actions.createTask.mockResolvedValue({ error: "Parent task not found" })
    await press("Close")
    expect(await screen.findByText(/Not saved. Task not found/)).toBeInTheDocument()
    expect(panel()).toBeInTheDocument()
    actions.updateTask.mockClear()
    actions.createTask.mockClear()
    await press("close without saving")
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    await wait(3000)
    expect(actions.updateTask).not.toHaveBeenCalled()
    expect(actions.createTask).not.toHaveBeenCalled()
  })

  it("is no title at all: then it is the last one that was", async () => {
    await open()
    await user.clear(screen.getByLabelText("Title"))
    await user.type(screen.getByLabelText("Title"), "Buy oat milk")
    await wait()
    await user.clear(screen.getByLabelText("Title"))
    await wait()
    expect(actions.updateTask.mock.calls).toEqual([["t1", { title: "Buy oat milk" }]])
  })
})

describe("the end of a task", () => {
  it("is finished with what was typed, and can be taken back after the panel is gone", async () => {
    await open()
    await user.type(screen.getByLabelText("Title"), "!")
    await press("Finish Buy milk")
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    expect(actions.updateTask).toHaveBeenCalledWith("t1", { title: "Buy milk!" })
    expect(actions.completeTask).toHaveBeenCalledWith("t1", "2027-01-08")
    expect(screen.getByText("Finished “Buy milk!”")).toBeInTheDocument()
    await press("Undo")
    expect(actions.updateTask).toHaveBeenLastCalledWith("t1", { status: "todo" })
  })

  it("is deleted without a question, and Undo brings it back", async () => {
    actions.deleteTask.mockResolvedValue({ success: true, trashId: "k1" })
    await open()
    await press("Delete this task")
    await waitFor(() => expect(panel()).not.toBeInTheDocument())
    expect(screen.getByText("Deleted “Buy milk”")).toBeInTheDocument()
    await press("Undo")
    expect(actions.restoreTask).toHaveBeenCalledWith("k1")
  })

  it("stays when that fails", async () => {
    actions.deleteTask.mockResolvedValue({ error: "Failed to delete task" })
    await open()
    await press("Delete this task")
    expect(await screen.findByText("Failed to delete task")).toBeInTheDocument()
    expect(panel()).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Delete this task" })).toBeEnabled()
  })

  it("can be reopened", async () => {
    actions.getTaskDetails.mockResolvedValue({ ...loaded, task: { ...task, status: "completed" } })
    await open()
    await press("Reopen Buy milk")
    await wait()
    expect(actions.updateTask).toHaveBeenCalledWith("t1", { status: "todo" })
  })
})

describe("the steps", () => {
  it("shows which one was looked for", async () => {
    window.history.replaceState(null, "", "/today?task=s1")
    page()
    expect(await screen.findByRole("listitem", { current: true })).toHaveTextContent("Find a bag")
  })

  it("are ticked off, deleted and added, and counted", async () => {
    await open()
    expect(screen.getByRole("heading", { name: "Steps 0/1" })).toBeInTheDocument()
    await user.click(screen.getByRole("checkbox", { name: "Find a bag" }))
    expect(actions.updateTask).toHaveBeenLastCalledWith("s1", { status: "completed" })
    await press("Delete step Find a bag")
    expect(actions.deleteTask).toHaveBeenCalledWith("s1")
    await user.type(screen.getByLabelText("Add a step"), "Ask the price{Enter}")
    expect(actions.createTask).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.getByLabelText("Add a step")).toHaveValue(""))
    expect(actions.getTaskDetails.mock.calls.length).toBeGreaterThan(3) // and looked at again
  })

  it("are added one after the other, and none twice or lost", async () => {
    let answer!: (res: object) => void
    actions.createTask.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    await open()
    const field = screen.getByLabelText("Add a step")
    await user.type(field, "One{Enter}{Enter}")
    await user.clear(field)
    await user.type(field, "Two{Enter}")
    const asked = () => actions.createTask.mock.calls.map(([{ title }]) => title)
    expect(asked()).toEqual(["One"])
    await act(async () => answer({ error: "Parent task not found" }))
    expect(asked()).toEqual(["One", "Two"])
    await act(async () => answer({ success: true }))
    expect(screen.getByRole("alert")).toHaveTextContent('"One" was not added. Parent task not found')
  })

  it("can come from the AI, those that are wanted", async () => {
    ;(global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ subtasks: ["Compare", "Pay"] }) })
    await open()
    await press(/suggest/i)
    await user.click(await screen.findByRole("checkbox", { name: "Pay" }))
    await press("Add 1 selected")
    expect(actions.createTask.mock.calls.map(([{ title }]) => title)).toEqual(["Compare"])
  })
})

describe("the AI", () => {
  const ask = async (changes: object) => {
    ;(global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ changes }) })
    await open()
    await user.type(screen.getByLabelText(/tell the ai/i), "urgent{Enter}")
  }

  it("changes what it was told to, says what, and that can be taken back", async () => {
    await ask({ priority: "high", tags: ["work"], recurrence: null })
    expect(await screen.findByText(/^Changed: Priority, Tags \(without home\), Repeat\./)).toBeInTheDocument()
    await wait()
    expect(actions.updateTask).toHaveBeenLastCalledWith("t1", { priority: "high", tags: ["work"] })
    await user.click(within(panel()!).getByRole("button", { name: "Undo" }))
    await wait()
    expect(actions.updateTask).toHaveBeenLastCalledWith("t1", { priority: "none", tags: ["home"] })
  })

  it("says so when it found nothing to do", async () => {
    await ask({})
    expect(await screen.findByRole("alert")).toHaveTextContent("didn't find anything to change")
  })
})
