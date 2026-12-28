import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import TaskCard from "@/components/tasks/TaskCard"
import NoteBar from "@/components/ui/NoteBar"
import { showNote } from "@/lib/note"
import { rolling } from "@/lib/rolling"
import { listenToTaskUpdates } from "@/lib/taskEvents"
import type { Task } from "@/types/task"

jest.mock("next/navigation", () => jest.requireActual("next/dist/client/components/unrecognized-action-error"))
jest.mock("@/app/actions/tasks", () => ({
  completeTask: jest.fn(), updateTask: jest.fn(), undoCompleteTask: jest.fn(), deleteTask: jest.fn(), restoreTask: jest.fn(),
}))
jest.mock("react-markdown", () => ({ children }: { children: string }) => <p>{children}</p>)
jest.mock("remark-gfm", () => () => {})
const actions = jest.requireMock("@/app/actions/tasks") as Record<string, jest.Mock>

const task = (given: Partial<Task> = {}): Task => ({ id: "t1", title: "Buy milk", status: "todo", priority: "none", ...given })
const show = (given?: Partial<Task>, steps?: Task[]) =>
  render(
    <>
      <TaskCard task={task(given)} subtasks={steps} />
      <NoteBar />
    </>,
  )
const refreshed = jest.fn()
let stop: () => void
let user: ReturnType<typeof userEvent.setup>

beforeEach(() => {
  user = userEvent.setup()
  jest.clearAllMocks()
  for (const action of Object.values(actions)) action.mockResolvedValue({ success: true })
  act(() => showNote(null))
  stop = listenToTaskUpdates(refreshed)
})
afterEach(() => stop())

it("says what there is to know about a task", () => {
  show(
    {
      description: "Two litres", priority: "high", dueDate: "2026-12-28T00:00", timeEstimateMin: 30, actualMin: 45,
      recurrence: { freq: "weekly" }, tags: [{ id: "g", name: "home" }], reminders: [{ id: "m", triggerAt: "2026-12-28T09:00:00Z" }],
    },
    [task({ id: "s1", status: "completed" }), task({ id: "s2" })],
  )
  for (const said of ["Two litres", "High priority", "Mon, Dec 28", "45m spent of 30m", "1/2 steps", "Weekly", "1 reminder", "#home"]) {
    expect(screen.getByText(said)).toBeInTheDocument()
  }
})

it("says nothing of what there is not", () => {
  show()
  expect(screen.getByRole("heading").parentElement).toHaveTextContent(/^Buy milk$/)
})

it("opens the task from its title", async () => {
  window.history.replaceState(null, "", "/tasks")
  show()
  await user.click(screen.getByRole("button", { name: "Buy milk" }))
  expect(window.location.search).toBe("?task=t1")
})

it("finishes the task, shows it at once, and lets that be taken back", async () => {
  let answer!: (res: object) => void
  actions.completeTask.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  show({ status: "in-progress", dueDate: "2026-12-28T00:00" })
  await user.click(screen.getByRole("button", { name: "Finish Buy milk" }))
  expect(screen.getByRole("button", { name: "Reopen Buy milk" })).toBeDisabled()
  await act(async () => answer({ success: true }))
  expect(actions.completeTask).toHaveBeenCalledWith("t1", "2026-12-28") // the day it was shown on
  expect(refreshed).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(actions.updateTask).toHaveBeenCalledWith("t1", { status: "in-progress" })
})

it("says when a repeating one is next, and takes that back as a whole", async () => {
  actions.completeTask.mockResolvedValue({ success: true, before: { completedCount: 3 }, next: "2027-01-04" })
  show({ recurrence: { freq: "weekly" } })
  await user.click(screen.getByRole("button", { name: "Finish Buy milk" }))
  expect(await screen.findByText("Finished “Buy milk”. Next: Mon, Jan 4")).toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Undo" }))
  expect(actions.undoCompleteTask).toHaveBeenCalledWith("t1", { completedCount: 3 })
})

it("does not finish a repeating one that was just sent to Completed from elsewhere", async () => {
  rolling.add("t1")
  show({ recurrence: { freq: "weekly" } })
  await user.click(screen.getByRole("button", { name: "Finish Buy milk" }))
  expect(actions.completeTask).not.toHaveBeenCalled()
  rolling.delete("t1")
})

it("finishes one task with a double click", () => {
  show()
  fireEvent.click(screen.getByRole("button", { name: "Finish Buy milk" }), { detail: 2 })
  expect(actions.completeTask).not.toHaveBeenCalled()
})

it("goes back and says why when it could not be finished", async () => {
  actions.completeTask.mockResolvedValue({ error: "Task not found" })
  show()
  await user.click(screen.getByRole("button", { name: "Finish Buy milk" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("Task not found")
  expect(screen.getByRole("button", { name: "Finish Buy milk" })).toBeEnabled()
})

it("reopens one that is done", async () => {
  show({ status: "completed" })
  await user.click(screen.getByRole("button", { name: "Reopen Buy milk" }))
  await waitFor(() => expect(actions.updateTask).toHaveBeenCalledWith("t1", { status: "todo" }))
})
