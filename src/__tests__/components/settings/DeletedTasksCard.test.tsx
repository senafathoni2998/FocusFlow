import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import DeletedTasksCard from "@/components/settings/DeletedTasksCard"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))
jest.mock("@/app/actions/tasks", () => ({ restoreTask: jest.fn() }))
const { restoreTask } = jest.requireMock("@/app/actions/tasks") as { restoreTask: jest.Mock }

const rent = { id: "k1", title: "Rent", steps: 2, day: "2026-12-27" }
const milk = { id: "k2", title: "Milk", steps: 0, day: "2026-12-26" }
beforeEach(() => restoreTask.mockReset().mockResolvedValue({ success: true }))

it("brings a task back, and leaves the others", async () => {
  render(<DeletedTasksCard tasks={[rent, milk]} />)
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent("RentSun, Dec 27, with 2 steps")
  await userEvent.click(screen.getByRole("button", { name: "Bring back Rent" }))
  expect(restoreTask).toHaveBeenCalledWith("k1")
  await waitFor(() => expect(screen.queryByText("Rent")).not.toBeInTheDocument())
  expect(screen.getByText("Milk")).toBeInTheDocument()
  expect(mockRefresh).toHaveBeenCalled()
})

it("says why it could not, and keeps it on the list", async () => {
  restoreTask.mockResolvedValue({ error: "The task that this was a step of is gone." })
  render(<DeletedTasksCard tasks={[rent]} />)
  await userEvent.click(screen.getByRole("button", { name: "Bring back Rent" }))
  expect(await screen.findByRole("alert")).toHaveTextContent("The task that this was a step of is gone.")
  expect(screen.getByText("Rent")).toBeInTheDocument()
})

it("says so when there is nothing", () => {
  render(<DeletedTasksCard tasks={[]} />)
  expect(screen.getByText("Nothing was deleted in the last 30 days.")).toBeInTheDocument()
})
