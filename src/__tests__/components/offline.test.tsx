/**
 * Every place that waits for the server, without a connection.
 *
 * A server action then rejects instead of answering. Forms stopped at "Saving..."
 * for good, and boards called router.refresh(), which without a connection loads
 * the whole page anew and leaves the browser's own "no internet" page.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import CommandPalette from "@/components/search/CommandPalette"
import GoalBoard from "@/components/goals/GoalBoard"
import GoalDetail from "@/components/goals/GoalDetail"
import GoalForm from "@/components/goals/GoalForm"
import HabitBoard from "@/components/habits/HabitBoard"
import HabitForm from "@/components/habits/HabitForm"
import Navigation from "@/components/Navigation"
import AISettingsForm from "@/components/settings/AISettingsForm"
import DeleteAccountCard from "@/components/settings/DeleteAccountCard"
import CreateTaskForm from "@/components/tasks/CreateTaskForm"
import EditTaskForm from "@/components/tasks/EditTaskForm"
import QuickAddBar from "@/components/tasks/QuickAddBar"
import TaskCard from "@/components/tasks/TaskCard"
import type { Goal } from "@/types/goal"
import type { Habit } from "@/types/habit"
import type { Task } from "@/types/task"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh, push: jest.fn() }),
  usePathname: () => "/tasks",
}))

/** Server actions that never reach the server, but for the ones given. */
function mockOffline(but: Record<string, unknown> = {}) {
  const unreachable = () => Promise.reject(new TypeError("Failed to fetch"))
  return new Proxy(but, { get: (_, name: string) => but[name] ?? unreachable })
}
jest.mock("@/app/actions/tasks", () => mockOffline())
jest.mock("@/app/actions/lists", () => mockOffline())
const mockArchive = jest.fn()
jest.mock("@/app/actions/habits", () => mockOffline({ getArchivedHabits: () => mockArchive() }))
jest.mock("@/app/actions/account", () => mockOffline())
jest.mock("@/app/actions/search", () => mockOffline())
jest.mock("@/app/actions/settings", () => mockOffline())
const mockGoalTasks = jest.fn()
jest.mock("@/app/actions/goals", () =>
  mockOffline({ getGoalTasks: () => mockGoalTasks(), getArchivedGoals: () => mockArchive() }),
)
jest.mock("next-auth/react", () => ({
  signOut: () => Promise.reject(new TypeError("Failed to fetch")),
  useSession: () => ({ data: { user: { name: "Ada" } }, status: "authenticated" }),
}))
jest.mock("react-markdown", () => () => null)
jest.mock("remark-gfm", () => () => {})

const SORRY = /couldn't reach the server/i
const task = { id: "t1", title: "Buy milk", status: "todo", priority: "none" } as Task
const habit = {
  id: "h1", name: "Read", icon: "📖", color: "primary", frequencyType: "daily",
  weekdays: [], goalType: "achieve", checkIns: [],
} as unknown as Habit
const goal = {
  id: "g1", title: "Read more", icon: "🎯", color: "primary", progressType: "manual",
  currentValue: 0, manualProgress: 40, status: "active",
} as Goal

let user: ReturnType<typeof userEvent.setup>
const alert = jest.fn()
beforeEach(() => {
  user = userEvent.setup()
  jest.clearAllMocks()
  window.alert = alert
  window.confirm = () => true
  mockGoalTasks.mockResolvedValue([{ id: "t1", title: "Chapter 1", status: "todo" }])
})
afterEach(() => expect(mockRefresh).not.toHaveBeenCalled())

describe("a form says so, keeps what was typed, and can be sent again", () => {
  const onClose = jest.fn()
  it.each([
    ["new task", <CreateTaskForm key="" onClose={onClose} />, "Title *", "Create Task"],
    ["task", <EditTaskForm key="" task={task} onClose={onClose} />, "Title *", "Save Changes"],
    ["habit", <HabitForm key="" onClose={onClose} />, /name/i, "Create Habit"],
    ["goal", <GoalForm key="" onClose={onClose} />, "Title *", "Create Goal"],
    ["quick add", <QuickAddBar key="" />, "Quick add a task", "Add"],
  ])("%s", async (_, form, field, button) => {
    render(form)
    await user.type(screen.getByLabelText(field), "abc")
    await user.click(screen.getByRole("button", { name: button }))

    expect(await screen.findByText(SORRY)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: button })).toBeEnabled()
    expect(screen.getByLabelText(field)).toHaveDisplayValue(/abc$/)
    expect(onClose).not.toHaveBeenCalled()
  })

  it("deleting the account", async () => {
    render(<DeleteAccountCard />)
    await user.click(screen.getByRole("button", { name: /delete my account/i }))
    await user.type(screen.getByLabelText(/password/i), "secret")
    await user.click(screen.getByRole("button", { name: /delete/i }))
    expect(await screen.findByText(SORRY)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /delete/i })).toBeEnabled()
  })
})

describe("the subtasks of a task", () => {
  const step = { ...task, id: "s1", title: "Find a bag", parentTaskId: "t1" } as Task

  it("say so, and keep the one that was typed", async () => {
    render(<EditTaskForm task={task} subtasks={[step]} />)
    await user.type(screen.getByLabelText("Add a subtask"), "Ask the price")
    await user.click(screen.getByRole("button", { name: "Add" }))
    expect(await screen.findByText(SORRY)).toBeInTheDocument()
    expect(screen.getByLabelText("Add a subtask")).toHaveValue("Ask the price")
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled()
  })

  it("say so of the ones that the AI came up with, and keep them", async () => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ subtasks: ["Compare shops"] }) })) as never
    render(<EditTaskForm task={task} />)
    await user.click(screen.getByRole("button", { name: /suggest/i }))
    await user.click(await screen.findByRole("button", { name: "Add 1 selected" }))
    expect(await screen.findByText(SORRY)).toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: /compare shops/i })).toBeInTheDocument()
  })

  it.each(["Complete subtask Find a bag", "Delete subtask Find a bag"])("%s", async (name) => {
    const onUpdate = jest.fn()
    render(<EditTaskForm task={task} subtasks={[step]} onUpdate={onUpdate} />)
    await user.click(screen.getByLabelText(name))
    expect(await screen.findByText(SORRY)).toBeInTheDocument()
    expect(onUpdate).not.toHaveBeenCalled()
  })
})

describe("what was changed at once is changed back, and the page stays", () => {
  const said = () => waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringMatching(SORRY)))

  it("a habit", async () => {
    render(<HabitBoard habits={[habit]} />)
    await user.click(screen.getByRole("button", { name: /^Mark done today/ }))
    await said()
    expect(await screen.findByRole("button", { name: /^Mark done today/ })).toBeEnabled()
  })

  it("a deleted habit", async () => {
    render(<HabitBoard habits={[habit]} />)
    await user.click(screen.getByRole("button", { name: "Delete" }))
    await said()
    expect(await screen.findByText("Read")).toBeInTheDocument()
  })

  it("the progress of a goal", async () => {
    render(<GoalBoard goals={[goal]} />)
    await user.click(screen.getByRole("button", { name: "Increase progress" }))
    await said()
    expect(await screen.findByText("40%")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Increase progress" })).toBeEnabled()
  })

  it.each(["Archive", "Delete"])("a goal: %s", async (name) => {
    render(<GoalBoard goals={[goal]} />)
    await user.click(screen.getByRole("button", { name }))
    await said()
    expect(await screen.findByText("Read more")).toBeInTheDocument()
  })

  it("a task of a goal", async () => {
    const onChanged = jest.fn()
    render(<GoalDetail goal={goal} onClose={jest.fn()} onChanged={onChanged} />)
    await user.click(await screen.findByRole("checkbox"))
    await said()
    expect(screen.getByRole("checkbox")).toBeEnabled()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it("a deleted task", async () => {
    const onUpdate = jest.fn()
    render(<TaskCard task={task} onUpdate={onUpdate} />)
    await user.click(screen.getByRole("button", { name: "Delete" }))
    await said()
    expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled()
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it("the status of a task", async () => {
    const onUpdate = jest.fn()
    render(<TaskCard task={task} onUpdate={onUpdate} />)
    await user.selectOptions(screen.getByRole("combobox"), "completed")
    await said()
    expect(onUpdate).not.toHaveBeenCalled()
  })
})

it("the panel of a goal does not go on loading", async () => {
  mockGoalTasks.mockRejectedValue(new TypeError("Failed to fetch"))
  render(<GoalDetail goal={goal} onClose={jest.fn()} onChanged={jest.fn()} />)
  expect(await screen.findByText(SORRY)).toBeInTheDocument()
})

it.each([
  ["habits", <HabitBoard key="" habits={[habit]} />],
  ["goals", <GoalBoard key="" goals={[goal]} />],
])("the archive of the %s is not called empty before it has come", async (_, board) => {
  let fail = (_: Error) => {}
  mockArchive.mockReturnValue(new Promise((_, reject) => (fail = reject)))
  render(board)
  await user.click(screen.getByRole("button", { name: "Show archived" }))
  expect(screen.getByText("Loading…")).toBeInTheDocument()

  await act(async () => fail(new TypeError("Failed to fetch")))
  expect(screen.getByText(SORRY)).toBeInTheDocument()
  expect(screen.queryByText(/no archived/i)).not.toBeInTheDocument()
})

it("the choice of an AI provider goes back", async () => {
  const provider = (id: string) => ({ id, label: id, model: "m", configured: true })
  const settings = { preference: "groq", activeProvider: "groq", providers: [provider("groq"), provider("openai")] }
  render(<AISettingsForm settings={settings as never} />)
  await user.click(screen.getByRole("button", { name: /openai/ }))
  expect(await screen.findByText(SORRY)).toBeInTheDocument()
  expect(screen.getByRole("button", { name: /groq/ })).toHaveAttribute("aria-pressed", "true")
})

it("signing out says that it did not happen", async () => {
  render(<Navigation />)
  await user.click(screen.getAllByRole("button", { name: /sign out/i })[0])
  await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringMatching(SORRY)))
})

it("search does not go on searching", async () => {
  render(<CommandPalette />)
  await user.keyboard("{Control>}k{/Control}")
  const search = within(screen.getByRole("dialog"))
  await user.type(search.getByLabelText("Search everything"), "milk")
  expect(await search.findByText(SORRY)).toBeInTheDocument()
  expect(search.queryByText("Searching…")).not.toBeInTheDocument()
})
