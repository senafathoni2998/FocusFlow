/**
 * What the four forms have in common: the box they are in asks before it throws
 * away what was changed, and a form that is gone leaves the next one alone.
 */
import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent, { type UserEvent } from "@testing-library/user-event"
import GoalForm from "@/components/goals/GoalForm"
import HabitForm from "@/components/habits/HabitForm"
import CreateTaskForm from "@/components/tasks/CreateTaskForm"
import EditTaskForm from "@/components/tasks/EditTaskForm"
import Modal from "@/components/ui/Modal"

/** Answers the save under way. Server actions here take as long as the test likes. */
let answer: (result: { success: true } | { error: string }) => void
const mockSlow = () => new Promise((resolve) => (answer = resolve))
const mockCreate = jest.fn()
jest.mock("@/app/actions/tasks", () => ({
  createTask: (data: object) => (mockCreate(data), mockSlow()),
  updateTask: () => mockSlow(),
}))
jest.mock("@/app/actions/habits", () => ({ createHabit: () => mockSlow() }))
jest.mock("@/app/actions/goals", () => ({ createGoal: () => mockSlow(), getGoalOptions: async () => [] }))
jest.mock("@/app/actions/lists", () => ({ getLists: async () => [] }))

const task = { id: "t1", title: "Buy milk", priority: "none", reminders: [{ triggerAt: "2027-01-05T09:00:00Z" }] }
const press = (name: string | RegExp) => (user: UserEvent) => user.click(screen.getByRole("button", { name }))
const type = (label: string, text: string) => (user: UserEvent) => user.type(screen.getByLabelText(label), text)
const askAI = async (user: UserEvent) => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ changes: { priority: "high" } }) })) as never
  await user.type(screen.getByLabelText(/tell ai/i), "urgent")
  await user.click(screen.getByRole("button", { name: "Apply" }))
  await screen.findByText(/AI updated/)
}
const addReminder = async (user: UserEvent) => {
  // On another day than the reminder that the task has. On the same day this is that
  // very reminder in UTC, where CI runs, and nothing would have changed.
  await user.type(screen.getByLabelText("Reminder time"), "2027-01-08T09:00")
  await user.click(screen.getByRole("button", { name: "Add reminder" }))
}

const onClose = jest.fn()
const newTask = () => <CreateTaskForm onClose={onClose} />
const editTask = () => <EditTaskForm task={task as never} onClose={onClose} />
const newHabit = () => <HabitForm onClose={onClose} />
const newGoal = () => <GoalForm onClose={onClose} />

const confirm = jest.spyOn(window, "confirm").mockReturnValue(false)
beforeEach(() => {
  onClose.mockClear()
  confirm.mockClear()
  mockCreate.mockClear()
})

it.each([
  ["a new task: its title", newTask, type("Title *", "a")],
  ["a new task: a reminder", newTask, addReminder],
  ["a task: a reminder", editTask, addReminder],
  ["a task: a reminder less", editTask, press(/remove reminder/i)],
  ["a task: what the AI filled in", editTask, askAI],
  ["a task: a step not added yet", editTask, type("Add a subtask", "a")],
  ["a habit: its colour", newHabit, press("danger")],
  ["a habit: an example", newHabit, press(/drink water/i)],
  ["a goal: its colour", newGoal, press("danger")],
  ["a goal: its notes", newGoal, type("Notes", "a")],
])("%s is not thrown away without asking", async (_, form, change) => {
  const user = userEvent.setup()
  render(<Modal label="Form" onClose={onClose}>{form()}</Modal>)
  await user.keyboard("{Escape}")
  expect(confirm).not.toHaveBeenCalled()
  expect(onClose).toHaveBeenCalledTimes(1) // nothing was changed yet

  await change(user)
  await user.keyboard("{Escape}")
  expect(confirm).toHaveBeenCalledWith("Discard your changes?")
  expect(onClose).toHaveBeenCalledTimes(1)
})

it.each([
  ["task", newTask, "Title *", "Create Task"],
  ["edited task", editTask, "Title *", "Save Changes"],
  ["habit", newHabit, "Name *", "Create Habit"],
  ["goal", newGoal, "Title *", "Create Goal"],
])("a %s saved after its form was closed does not close the form of the next one", async (_, form, field, button) => {
  const user = userEvent.setup()
  const { unmount } = render(form())
  await user.type(screen.getByLabelText(field), "a")
  await user.click(screen.getByRole("button", { name: button }))
  unmount()
  await act(async () => answer({ success: true }))
  expect(onClose).not.toHaveBeenCalled()

  render(form())
  await user.type(screen.getByLabelText(field), "a")
  await user.click(screen.getByRole("button", { name: button }))
  await act(async () => answer({ success: true }))
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
})

it.each([
  ["task", newTask, "Title *", "Create Task"],
  ["edited task", editTask, "Title *", "Save Changes"],
  ["habit", newHabit, "Name *", "Create Habit"],
  ["goal", newGoal, "Title *", "Create Goal"],
])("why a %s was not saved is read out", async (_, form, field, button) => {
  const user = userEvent.setup()
  render(form())
  await user.type(screen.getByLabelText(field), "a")
  await user.click(screen.getByRole("button", { name: button }))
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  await act(async () => answer({ error: "That did not work" }))
  expect(screen.getByRole("alert")).toHaveTextContent("That did not work")
})

describe("a step that is typed while the one before is on its way", () => {
  const steps = () => mockCreate.mock.calls.map(([{ title }]) => title)
  /** Enter on one, then another, and Save. */
  const typeTwoAndSave = async () => {
    const user = userEvent.setup()
    render(editTask())
    await user.type(screen.getByLabelText("Add a subtask"), "Find a bag{Enter}")
    await user.clear(screen.getByLabelText("Add a subtask"))
    await user.type(screen.getByLabelText("Add a subtask"), "Ask the price")
    await user.click(screen.getByRole("button", { name: "Save Changes" }))
  }

  it("is added too, before the task is saved", async () => {
    await typeTwoAndSave()
    expect(steps()).toEqual(["Find a bag"])
    await act(async () => answer({ success: true }))
    expect(steps()).toEqual(["Find a bag", "Ask the price"])
    await act(async () => answer({ success: true }))
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => answer({ success: true })) // the task itself
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("keeps the form open when the one before is refused, and says which that is", async () => {
    await typeTwoAndSave()
    await act(async () => answer({ error: "List not found" }))
    expect(screen.getByText('"Find a bag" was not added. List not found')).toBeInTheDocument()
    expect(screen.getByLabelText("Add a subtask")).toHaveValue("Ask the price")
    expect(onClose).not.toHaveBeenCalled()
  })
})
