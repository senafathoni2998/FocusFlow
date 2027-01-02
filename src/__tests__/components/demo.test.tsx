/**
 * What a visitor of a demo sees of it. That it opens and ends, and where it leads to then, is
 * tried with a server in e2e-demo/.
 */
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { getProviders, signIn, signOut } from "next-auth/react"
import ChatWidget from "@/components/chat/ChatWidget"
import DemoBar from "@/components/demo/DemoBar"
import StartDemo from "@/components/demo/StartDemo"
import TaskPanel from "@/components/tasks/TaskPanel"
import { DemoProvider } from "@/lib/demo/client"

jest.mock("next-auth/react", () => ({ getProviders: jest.fn(), signIn: jest.fn(), signOut: jest.fn() }))
jest.mock("@/app/actions/search", () => ({ globalSearch: jest.fn() }))
jest.mock("@/lib/chatAssistant", () => ({ getSuggestedActions: jest.fn(async () => ["Show my tasks"]) }))
jest.mock("@/app/actions/tasks", () => ({
  getTaskDetails: jest.fn(async () => ({
    task: { id: "t1", title: "Buy milk", description: "", status: "todo", priority: "none", dueDate: null, tags: [], reminders: [], recurrence: null },
    steps: [], lists: [], goals: [],
  })),
}))
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  usePathname: () => "/today",
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams("task=t1"),
}))
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ prefetch: _, ...props }: React.ComponentProps<"a"> & { prefetch?: boolean }) => <a {...props} />,
  useLinkStatus: () => ({ pending: false }),
}))

const user = userEvent.setup()
const inDemo = (what: React.ReactNode) => render(<DemoProvider on>{what}</DemoProvider>)
beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(getProviders).mockResolvedValue({ demo: {} } as never)
  jest.mocked(signIn).mockResolvedValue({ error: "CredentialsSignin" } as never)
  jest.mocked(signOut).mockResolvedValue(undefined as never)
  window.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as never
  global.fetch = jest.fn()
})

describe("the button", () => {
  const button = () => screen.getByRole("button")

  it("says what one gets, and starts one demo, however often it is pressed", async () => {
    let answer = (_: unknown) => {}
    jest.mocked(signIn).mockReturnValue(new Promise((resolve) => (answer = resolve)) as never)
    render(<StartDemo />)
    expect(screen.getByText(/No account needed\..* deleted after 3 hours\./)).toBeInTheDocument()

    await user.dblClick(screen.getByRole("button", { name: "Try the demo" }))
    expect(button()).toBeDisabled()
    expect(button()).toHaveTextContent("Getting it ready…")
    expect(signIn).toHaveBeenCalledTimes(1)
    expect(signIn).toHaveBeenCalledWith("demo", { redirect: false })
    answer({ error: "CredentialsSignin" })
    await waitFor(() => expect(button()).toBeEnabled())
  })

  it.each([
    ["the server has no room", () => {}],
    ["the server has an error", () => jest.mocked(signIn).mockRejectedValue(new Error("500"))],
    ["there is no server", () => jest.mocked(getProviders).mockResolvedValue(null)],
  ])("says so when %s, and can be pressed again", async (_, break_) => {
    break_()
    render(<StartDemo />)
    await user.click(button())
    expect(await screen.findByRole("alert")).toHaveTextContent("The demo can't start right now. Try again in a little while.")
    expect(button()).toBeEnabled()
    expect(button()).toHaveTextContent("Try the demo")
  })
})

it("the bar says what this is, and until when, and ends it", async () => {
  inDemo(<DemoBar at="5:20 PM" left={60_000} />)
  expect(screen.getByText("This is a demo with sample data. Everything in it is deleted at 5:20 PM.")).toBeInTheDocument()
  expect(screen.getByText("Demo. Deleted at 5:20 PM.")).toBeInTheDocument() // on a phone
  await user.click(screen.getByRole("button", { name: "End demo" }))
  expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/" }) // which deletes it: see events in lib/auth.ts
})

it("the assistant says what it would do, and takes no questions", async () => {
  inDemo(<ChatWidget />)
  await user.click(screen.getByRole("button", { name: "Open chat assistant" }))
  expect(screen.getByText("The assistant is switched off in this demo.")).toBeInTheDocument()
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Close chat" }))
  expect(fetch).not.toHaveBeenCalled()
})

it.each([[true, 0], [false, 1]])("a task offers what needs a model only where there can be one: %s", async (on, offers) => {
  render(<DemoProvider on={on}><TaskPanel /></DemoProvider>)
  const panel = within(await screen.findByRole("complementary", { name: "Task details" }))
  await panel.findByLabelText("Title")
  expect(panel.queryAllByRole("button", { name: /Suggest/ })).toHaveLength(offers)
  expect(panel.queryAllByRole("textbox", { name: /Tell the AI/ })).toHaveLength(offers)
  expect(panel.getByRole("textbox", { name: "Add a step" })).toBeInTheDocument()
})
