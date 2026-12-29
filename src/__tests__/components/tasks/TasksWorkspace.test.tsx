/**
 * Unit tests for TasksWorkspace — the container that owns filter/view state
 * (mirrored to the URL), the smart-list sidebar, the filter bar, and the create
 * modal. Child views are stubbed so these focus on wiring and horizon filtering.
 */

import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const mockReplace = jest.fn()
const mockRefresh = jest.fn()
let mockSearch = ""

jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ replace: mockReplace, refresh: mockRefresh, push: jest.fn() }),
  usePathname: () => "/tasks",
  useSearchParams: () => new URLSearchParams(mockSearch),
}))

jest.mock("react-markdown", () => () => null)
jest.mock("remark-gfm", () => () => {})
jest.mock("@/hooks/useTaskUpdates", () => ({ useTaskUpdates: jest.fn() }))
jest.mock("@/app/actions/tasks", () => ({
  reorderTask: jest.fn().mockResolvedValue({ success: true }),
  renumberTasks: jest.fn().mockResolvedValue({ success: true, count: 2 }),
  completeTask: jest.fn().mockResolvedValue({ success: true }),
  updateTask: jest.fn().mockResolvedValue({ success: true }),
}))
jest.mock("@/app/actions/lists", () => ({
  createList: jest.fn().mockResolvedValue({ success: true }),
  deleteList: jest.fn().mockResolvedValue({ success: true }),
  getLists: jest.fn().mockResolvedValue([]),
}))
jest.mock("@/app/actions/tags", () => ({
  deleteTag: jest.fn().mockResolvedValue({ success: true }),
}))
jest.mock("@/app/actions/savedFilters", () => ({
  createSavedFilter: jest.fn().mockResolvedValue({ success: true }),
  deleteSavedFilter: jest.fn().mockResolvedValue({ success: true }),
  getSavedFilters: jest.fn().mockResolvedValue([]),
}))

jest.mock("@/components/tasks/TaskBoard", () => {
  return function MockBoard({ tasks, onReorder, onRenumber }: any) {
    return (
      <div data-testid="board" data-count={tasks.length}>
        Board
        <p>{tasks.map((t: any) => `${t.id} is ${t.status}`).join(", ")}</p>
        <button onClick={() => onReorder("today", "in-progress", 5)}>drop among those in progress</button>
        <button onClick={() => onReorder("today", "completed", 15)}>drop among the completed</button>
        <button onClick={() => onRenumber("completed", ["today", "done"], "today")}>
          drop into a full Completed column
        </button>
      </div>
    )
  }
})
jest.mock("@/components/tasks/TaskListView", () => {
  return function MockList({ tasks }: any) {
    return <div data-testid="list" data-count={tasks.length}>List</div>
  }
})
jest.mock("@/components/tasks/TaskCalendarView", () => {
  return function MockCalendar({ tasks }: any) {
    return <div data-testid="calendar" data-count={tasks.length}>Calendar</div>
  }
})
jest.mock("@/components/tasks/TaskMatrixView", () => {
  return function MockMatrix({ tasks }: any) {
    return <div data-testid="matrix" data-count={tasks.length}>Matrix</div>
  }
})
jest.mock("@/components/tasks/CreateTaskForm", () => {
  return function MockCreate({ onClose }: any) {
    return (
      <div data-testid="create-form">
        <button onClick={onClose}>Close</button>
      </div>
    )
  }
})

import TasksWorkspace from "@/components/tasks/TasksWorkspace"
import TaskCard from "@/components/tasks/TaskCard"
import { completeTask, renumberTasks, reorderTask, updateTask } from "@/app/actions/tasks"
import { useTaskUpdates } from "@/hooks/useTaskUpdates"
import { listenToTaskUpdates } from "@/lib/taskEvents"
import type { Task } from "@/types/task"

const mk = (id: string, o: Partial<Task> = {}): Task =>
  ({
    id,
    title: id,
    description: null,
    status: o.status ?? "todo",
    priority: o.priority ?? "medium",
    dueDate: o.dueDate ?? null,
    order: o.order ?? 0,
    listId: o.listId ?? null,
    parentTaskId: o.parentTaskId ?? null,
  } as Task)

const tasks: Task[] = [
  mk("today", { dueDate: new Date() }),
  mk("open2", { status: "in-progress", dueDate: null }),
  mk("done", { status: "completed", dueDate: null }),
]

const testLists = [
  { id: "l1", name: "Work" },
  { id: "l2", name: "Home" },
]

const testTags = [{ id: "t1", name: "work" }]

describe("TasksWorkspace", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockSearch = ""
  })

  it("renders the header and New Task button", () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "+ New Task" })).toBeInTheDocument()
  })

  it("renders the smart-list sidebar with date horizons", () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByRole("button", { name: /Today/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /No Date/ })).toBeInTheDocument()
  })

  it("has the dates that are asked for less often behind a button", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.queryByRole("button", { name: /This Month/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "More dates" }))
    for (const name of [/This Month/, /Next Month/, /This Year/, /Next Year/]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument()
    }
  })

  it("says on a phone which tasks are shown, and offers the others on asking", async () => {
    mockSearch = "horizon=nextMonth&list=inbox"
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    const opener = screen.getByRole("button", { name: "Next Month, Inbox" })
    expect(opener).toHaveAttribute("aria-expanded", "false")
    await userEvent.click(opener)
    // One of those behind "More dates", and there because it is the one that is shown.
    expect(screen.getByRole("button", { name: /Next Month/, current: "page" })).toBeInTheDocument()
    expect(opener).toHaveAttribute("aria-expanded", "true")
    await userEvent.click(screen.getByRole("button", { name: /Tomorrow/ }))
    expect(opener).toHaveAttribute("aria-expanded", "false") // back to the tasks
  })

  it("shows what the server made of a card dropped into a full Completed column", async () => {
    // A recurring task comes back to To Do with its next date, and only the
    // server knows that date. Without the refresh the board keeps showing it as
    // finished.
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)

    await userEvent.click(screen.getByRole("button", { name: "drop into a full Completed column" }))

    expect(renumberTasks).toHaveBeenCalledWith("completed", ["today", "done"], "today")
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1))
  })

  it("has a card dropped among the completed finished at that place", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)

    await userEvent.click(screen.getByRole("button", { name: "drop among the completed" }))

    expect(screen.getByText(/today is completed/)).toBeInTheDocument()
    expect(reorderTask).toHaveBeenCalledWith({ id: "today", newStatus: "completed", newOrder: 15 })
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1))
  })

  it("counts a repeating task as done once, wherever it is moved before the server has answered", async () => {
    let answer = (_: unknown) => {}
    ;(reorderTask as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const daily = { ...tasks[0], recurrence: { freq: "daily" } } as Task
    render(<TasksWorkspace tasks={[daily, tasks[2]]} lists={testLists} allTags={testTags} />)
    const drop = screen.getByRole("button", { name: "drop among the completed" })

    await userEvent.click(drop)
    await userEvent.click(drop)
    await userEvent.click(screen.getByRole("button", { name: "drop into a full Completed column" }))
    expect(reorderTask).toHaveBeenCalledTimes(1)
    expect(renumberTasks).not.toHaveBeenCalled()

    await act(async () => answer({ success: true }))
    await userEvent.click(drop) // the next occurrence
    expect(reorderTask).toHaveBeenCalledTimes(2)
  })

  it("counts it once when its own button finished it first, too", async () => {
    let answer = (_: unknown) => {}
    ;(completeTask as jest.Mock).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    const daily = { ...tasks[0], recurrence: { freq: "daily" } } as Task
    render(<TasksWorkspace tasks={[daily, tasks[2]]} lists={testLists} allTags={testTags} />)
    const card = render(<TaskCard task={daily} />)
    const finish = () => userEvent.click(screen.getByRole("button", { name: `Finish ${daily.title}` }))

    await finish()
    await userEvent.click(screen.getByRole("button", { name: "drop among the completed" }))
    expect(reorderTask).not.toHaveBeenCalled()
    card.unmount()
    render(<TaskCard task={daily} />) // in another view
    await finish()
    expect(completeTask).toHaveBeenCalledTimes(1)

    await act(async () => answer({ success: true }))
    await finish() // the next occurrence
    expect(completeTask).toHaveBeenCalledTimes(2)
  })

  it("counts it once when the board moved it on just before", async () => {
    const answers: ((_: unknown) => void)[] = []
    ;(reorderTask as jest.Mock).mockImplementation(() => new Promise((resolve) => answers.push(resolve)))
    const daily = { ...tasks[0], recurrence: { freq: "daily" } } as Task
    render(<TasksWorkspace tasks={[daily, tasks[2]]} lists={testLists} allTags={testTags} />)
    const drop = screen.getByRole("button", { name: "drop among the completed" })

    await userEvent.click(screen.getByRole("button", { name: "drop among those in progress" }))
    await userEvent.click(drop)
    await act(async () => answers[0]({ success: true })) // of the move before
    await userEvent.click(drop)
    const done = (reorderTask as jest.Mock).mock.calls.filter(([move]) => move.newStatus === "completed")
    await act(async () => answers.forEach((answer) => answer({ success: true })))
    ;(reorderTask as jest.Mock).mockResolvedValue({ success: true })
    expect(done).toHaveLength(1)
  })

  it("lets a task that does not repeat go on while its own button is still being answered", async () => {
    ;(completeTask as jest.Mock).mockReturnValueOnce(new Promise(() => {}))
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    render(<TaskCard task={tasks[0]} />)

    await userEvent.click(screen.getByRole("button", { name: `Finish ${tasks[0].title}` }))
    await userEvent.click(screen.getByRole("button", { name: "drop among the completed" }))
    expect(reorderTask).toHaveBeenCalledTimes(1)
  })

  it("has an open task ask how it is after a card was moved, without loading the page for that", async () => {
    const told = jest.fn()
    const stop = listenToTaskUpdates(told)
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: "drop among those in progress" }))
    await waitFor(() => expect(told).toHaveBeenCalledTimes(1))
    const onUpdate = (useTaskUpdates as jest.Mock).mock.lastCall[0]
    act(() => onUpdate(told.mock.calls[0][0]))
    expect(mockRefresh).not.toHaveBeenCalled()
    act(() => onUpdate({ type: "task-updated" })) // from the assistant, say
    expect(mockRefresh).toHaveBeenCalledTimes(1)
    stop()
  })

  it("puts the card back, and says why, when the server refuses", async () => {
    window.alert = jest.fn()
    ;(reorderTask as jest.Mock).mockResolvedValueOnce({ error: "Task not found" })
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)

    await userEvent.click(screen.getByRole("button", { name: "drop among the completed" }))

    expect(await screen.findByText(/today is todo/)).toBeInTheDocument()
    expect(window.alert).toHaveBeenCalledWith("Task not found")
    expect(mockRefresh).toHaveBeenCalledTimes(1)
  })

  it("leaves out what can't start yet, until it is asked for", async () => {
    const inAWeek = new Date(Date.now() + 7 * 86400_000)
    const later = { ...mk("later", { dueDate: null }), startDate: inAWeek } as Task
    const { unmount } = render(<TasksWorkspace tasks={[...tasks, later]} lists={testLists} allTags={testTags} />)
    const board = () => screen.getByTestId("board").getAttribute("data-count")
    expect(board()).toBe("3")
    expect(screen.getByRole("button", { name: /No Date/ })).toHaveTextContent("No Date2") // as if it were not there
    await userEvent.click(screen.getByRole("button", { name: "Show 1 that can't start yet" }))
    expect(board()).toBe("4")
    await userEvent.click(screen.getByRole("button", { name: "Hide 1 that can't start yet" }))
    expect(board()).toBe("3")
    unmount()

    mockSearch = "view=calendar"
    render(<TasksWorkspace tasks={[...tasks, later]} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("calendar")).toHaveAttribute("data-count", "4")
  })

  it("leaves that out from the first byte on, by the day of the server", () => {
    const { renderToStaticMarkup } = jest.requireActual("react-dom/server.node")
    const later = { ...mk("later", { dueDate: null }), startDate: "2027-01-05T00:00" } as Task
    const page = (serverDay: string) =>
      renderToStaticMarkup(<TasksWorkspace tasks={[...tasks, later]} lists={testLists} allTags={testTags} serverDay={serverDay} />)
    expect(page("2027-01-04")).toContain('data-count="3"')
    expect(page("2027-01-05")).toContain('data-count="4"')
  })

  it("shows the board view by default", () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("board")).toBeInTheDocument()
    expect(screen.queryByTestId("list")).not.toBeInTheDocument()
  })

  it("selecting a horizon writes ?horizon to the URL", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: /Tomorrow/ }))
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("horizon=tomorrow"), expect.anything())
  })

  it("switching to the list view writes ?view=list", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: "list" }))
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("view=list"), expect.anything())
  })

  it("renders the list view when ?view=list", () => {
    mockSearch = "view=list"
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("list")).toBeInTheDocument()
    expect(screen.queryByTestId("board")).not.toBeInTheDocument()
  })

  it("toggling a status pill writes ?status", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: "To Do" }))
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("status=todo"), expect.anything())
  })

  it("typing in search writes the whole term to ?q", async () => {
    // Regression: the input used to be fully controlled by useSearchParams, whose
    // only writer is a router.replace inside a transition, so React restored the
    // pre-keystroke value and all but the last character were dropped — "report"
    // reached the URL as ?q=t. A local draft plus a debounce keeps every keystroke.
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    const box = screen.getByLabelText("Search tasks")
    await userEvent.type(box, "report")

    expect(box).toHaveValue("report")
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        expect.stringContaining("q=report"),
        expect.anything(),
      ),
    )
  })

  it("opens the create-task modal from the New Task button", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: "+ New Task" }))
    expect(screen.getByTestId("create-form")).toBeInTheDocument()
  })

  it("filters by horizon before handing tasks to the view (No Date → 2)", () => {
    mockSearch = "horizon=noDate"
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("board")).toHaveAttribute("data-count", "2")
  })

  it("renders the Lists section with Inbox and custom lists", () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByRole("button", { name: /Inbox/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Work" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Home" })).toBeInTheDocument()
  })

  it("selecting a list writes ?list=<id>", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: "Work" }))
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("list=l1"), expect.anything())
  })

  it("clicking Inbox writes ?list=inbox", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: /Inbox/ }))
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("list=inbox"), expect.anything())
  })

  it("filters tasks to the selected list", () => {
    mockSearch = "list=l1"
    render(<TasksWorkspace tasks={[mk("w", { listId: "l1" }), mk("i", {})]} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("board")).toHaveAttribute("data-count", "1")
  })

  it("excludes subtasks (parentTaskId set) from the top-level views", () => {
    render(<TasksWorkspace tasks={[mk("p"), mk("s", { parentTaskId: "p" })]} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("board")).toHaveAttribute("data-count", "1")
  })

  it("renders tag filter chips from allTags", () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByRole("button", { name: "#work" })).toBeInTheDocument()
  })

  it("selecting a tag writes ?tags", async () => {
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    await userEvent.click(screen.getByRole("button", { name: "#work" }))
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("tags=t1"), expect.anything())
  })

  it("filters tasks by tag", () => {
    mockSearch = "tags=t1"
    const tagged = { ...mk("a"), tags: [{ id: "t1", name: "work" }] } as any
    render(<TasksWorkspace tasks={[tagged, mk("b")]} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("board")).toHaveAttribute("data-count", "1")
  })

  it("applies a saved view by replacing the URL with its query", async () => {
    const savedFilters = [{ id: "s1", name: "Saved A", query: "priority=high" }]
    render(
      <TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} savedFilters={savedFilters} />
    )
    await userEvent.click(screen.getByRole("button", { name: "Saved A" }))
    expect(mockReplace).toHaveBeenCalledWith("/tasks?priority=high", { scroll: false })
  })

  it("highlights the saved view whose query matches the current URL", () => {
    mockSearch = "horizon=today"
    const savedFilters = [{ id: "s1", name: "Saved A", query: "horizon=today" }]
    render(
      <TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} savedFilters={savedFilters} />
    )
    expect(screen.getByRole("button", { name: "Saved A" })).toHaveAttribute("aria-current", "page")
  })

  it("shows a view saved by a phone that had another name for the next 7 days", () => {
    mockSearch = "horizon=next7"
    const savedFilters = [{ id: "s1", name: "This week", query: "horizon=next7" }]
    render(
      <TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} savedFilters={savedFilters} />
    )
    expect(screen.getByTestId("board")).toHaveAttribute("data-count", "1")
    expect(screen.getByRole("button", { name: /Next 7 Days/, current: "page" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "This week" })).toHaveAttribute("aria-current", "page")
  })

  it("renders the calendar view for ?view=calendar", () => {
    mockSearch = "view=calendar"
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("calendar")).toBeInTheDocument()
    expect(screen.queryByTestId("board")).not.toBeInTheDocument()
  })

  it("renders the matrix view for ?view=matrix", () => {
    mockSearch = "view=matrix"
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("matrix")).toBeInTheDocument()
  })

  it("calendar/matrix ignore the horizon filter (show all tasks, not the horizon subset)", () => {
    // With a board + horizon=today only today's task shows; the calendar ignores
    // the horizon and shows every top-level task.
    mockSearch = "view=calendar&horizon=today"
    render(<TasksWorkspace tasks={tasks} lists={testLists} allTags={testTags} />)
    expect(screen.getByTestId("calendar")).toHaveAttribute("data-count", String(tasks.length))
  })

  it("goes on to the next day when it is left open", () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 23, 59, 30) })
    mockSearch = "horizon=today"
    render(
      <TasksWorkspace
        tasks={[mk("tomorrow", { dueDate: new Date(2026, 11, 29) })]}
        lists={testLists}
        allTags={testTags}
        goals={[]}
      />,
    )
    expect(screen.getByTestId("board")).toHaveAttribute("data-count", "0")
    act(() => jest.advanceTimersByTime(60_000))
    expect(screen.getByTestId("board")).toHaveAttribute("data-count", "1")
    jest.useRealTimers()
  })
})
