import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import CommandPalette from "@/components/search/CommandPalette"
import Modal, { useUnsaved } from "@/components/ui/Modal"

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

it("opens a task where the user is, also a step", async () => {
  window.history.replaceState(null, "", "/habits")
  mockSearch.mockResolvedValue([{ id: "s1", type: "task", title: "Find a bag", subtitle: "Step of Buy groceries" }])
  await user.keyboard("bag")
  await user.click(await screen.findByText("Find a bag"))
  expect(window.location.pathname + window.location.search).toBe("/habits?task=s1")
  expect(mockPush).not.toHaveBeenCalled()
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it("does not open a result of what was typed before", async () => {
  mockSearch.mockResolvedValue([list("a")])
  await user.keyboard("li")
  await screen.findByText("List a")
  await user.keyboard("s{Enter}")
  expect(mockPush).not.toHaveBeenCalled()
})

it("stays away while another dialog is open: a hit would throw away what was typed in there", async () => {
  await user.keyboard("{Control>}k{/Control}") // closed again
  function Form() {
    useUnsaved({ title: "Typed" })
    return <input aria-label="Title" />
  }
  const form = render(<Modal label="New task" onClose={() => {}}><Form /></Modal>)

  await user.type(screen.getByLabelText("Title"), "Pay rent")
  await user.keyboard("{Control>}k{/Control}")
  expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument()
  expect(screen.getByLabelText("Title")).toHaveValue("Pay rent")

  form.unmount()
  await user.keyboard("{Control>}k{/Control}")
  expect(screen.getByRole("dialog", { name: "Search" })).toBeInTheDocument()
})
