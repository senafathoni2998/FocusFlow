import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import CommandPalette from "@/components/search/CommandPalette"

const mockPush = jest.fn()
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }))
const mockSearch = jest.fn()
jest.mock("@/app/actions/search", () => ({ globalSearch: (q: string) => mockSearch(q) }))

const list = (id: string) => ({ id, type: "list", title: `List ${id}` })

let user: ReturnType<typeof userEvent.setup>
beforeEach(async () => {
  jest.clearAllMocks()
  user = userEvent.setup()
  render(<CommandPalette />)
  await user.keyboard("{Control>}k{/Control}")
})

it("opens what is chosen with the arrows and Enter", async () => {
  mockSearch.mockResolvedValue([list("a"), list("b")])
  await user.keyboard("li")
  await screen.findByText("List b")
  await user.keyboard("{ArrowDown}{Enter}")
  expect(mockPush).toHaveBeenCalledWith("/tasks?list=b")
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it.each([
  ["a task", { title: "Buy milk & bread" }, "Buy%20milk%20%26%20bread"],
  ["a step, in its task", { title: "Find a bag", of: "Buy groceries" }, "Buy%20groceries"],
])("shows %s in the list, which has them all", async (_, hit, q) => {
  // The board has no column for a task that will not be done, and no card for a step.
  mockSearch.mockResolvedValue([{ id: "t1", type: "task", ...hit }])
  await user.keyboard("bu")
  await user.click(await screen.findByText(hit.title))
  expect(mockPush).toHaveBeenCalledWith(`/tasks?view=list&q=${q}`)
})

it("does not open a result of what was typed before", async () => {
  mockSearch.mockResolvedValue([list("a")])
  await user.keyboard("li")
  await screen.findByText("List a")
  await user.keyboard("s{Enter}")
  expect(mockPush).not.toHaveBeenCalled()
})
