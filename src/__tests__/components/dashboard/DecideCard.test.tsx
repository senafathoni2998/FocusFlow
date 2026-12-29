import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import DecideCard from "@/components/dashboard/DecideCard"
import NoteBar from "@/components/ui/NoteBar"
import { showNote } from "@/lib/note"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))
jest.mock("@/app/actions/tasks", () => ({ moveTasks: jest.fn(), updateTask: jest.fn() }))
const { moveTasks, updateTask } = jest.requireMock("@/app/actions/tasks") as Record<string, jest.Mock>

const TODAY = "2026-12-28"
const task = (title: string, given = {}) => ({
  id: title, title, status: "todo", priority: "none", dueDate: "2026-12-10T00:00", postponed: 3, why: "Put off 3 times", ...given,
})
const open = (n = 2) =>
  render(
    <>
      <DecideCard tasks={["Taxes", "Attic", "C", "D", "E", "F"].slice(0, n).map((t) => task(t))} today={TODAY} />
      <NoteBar />
    </>,
  )
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }))
const shown = () => screen.queryAllByRole("listitem").map((line) => line.querySelector("button")!.textContent)

beforeEach(() => {
  act(() => showNote(null))
  window.history.replaceState(null, "", "/dashboard")
  moveTasks.mockReset().mockResolvedValue({ success: true })
  updateTask.mockReset().mockResolvedValue({ success: true })
})

it("gives a task a day, and takes that back", async () => {
  open()
  await press("Do Taxes today")
  expect(moveTasks).toHaveBeenLastCalledWith([{ id: "Taxes", to: TODAY }])
  expect(shown()).toEqual(["Attic"])
  await press("Undo")
  expect(moveTasks).toHaveBeenLastCalledWith([{ id: "Taxes", to: "2026-12-10" }])
  await waitFor(() => expect(shown()).toContain("Taxes"))
})

it("lets one go without deleting it, and takes that back", async () => {
  open()
  await press("Let go of Taxes")
  expect(updateTask).toHaveBeenLastCalledWith("Taxes", { status: "wont-do" })
  expect(shown()).toEqual(["Attic"])
  await press("Undo")
  expect(updateTask).toHaveBeenLastCalledWith("Taxes", { status: "todo" })
})

it("opens one to be broken up", async () => {
  open()
  await press("Break up Taxes")
  expect(window.location.search).toBe("?task=Taxes")
})

it("puts it back when that could not be saved", async () => {
  moveTasks.mockResolvedValue({ error: "Failed to move" })
  open()
  await press("Do Taxes today")
  await waitFor(() => expect(shown()).toEqual(["Taxes", "Attic"]))
  expect(screen.getByRole("alert")).toHaveTextContent("Failed to move")
})

it("shows five at a time, and nothing when there is none", () => {
  const { unmount } = open(6)
  expect(shown()).toHaveLength(5)
  expect(screen.getByText("1 more after these.")).toBeInTheDocument()
  unmount()
  open(0)
  expect(screen.queryByRole("heading")).not.toBeInTheDocument()
})
