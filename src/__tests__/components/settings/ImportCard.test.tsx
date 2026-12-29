import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import ImportCard from "@/components/settings/ImportCard"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))
// jsdom has files, but cannot read them as a browser does.
Blob.prototype.text ??= function (this: Blob) {
  return new Promise<string>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.readAsText(this)
  })
}

const send = global.fetch as jest.Mock

const data = { formatVersion: 1, tasks: Array(12).fill({}), lists: Array(3).fill({}), tags: [{}], habits: [], focusSessions: [{}, {}] }
const file = (content: string) => new File([content], "focusflow-export.json", { type: "application/json" })
const choose = (content = JSON.stringify(data)) => userEvent.upload(screen.getByLabelText("Export file"), file(content))
const add = () => screen.findByRole("button", { name: "Add to this account" })
const answer = (status: number, body: unknown) =>
  send.mockResolvedValue({ status, json: async () => (typeof body === "string" ? JSON.parse(body) : body) })
const none = { lists: 0, tags: 0, tasks: 0, habits: 0, goals: 0, focusSessions: 0, savedFilters: 0 }

beforeEach(() => {
  send.mockReset()
  mockRefresh.mockReset()
})

it("shows what is in the file before anything is sent", async () => {
  render(<ImportCard />)
  await choose()
  expect(await screen.findByText("In this file: 12 tasks, 3 lists, 1 tag, 2 focus sessions.")).toBeInTheDocument()
  expect(await add()).toBeEnabled()
  expect(send).not.toHaveBeenCalled()
})

it("adds it, and says what was added and what was there", async () => {
  answer(200, { added: { ...none, tasks: 11, lists: 3 }, already: { ...none, tasks: 1, tags: 1 }, unreadable: 2 })
  render(<ImportCard />)
  await choose()
  await userEvent.click(await add())
  const [url, init] = send.mock.calls[0]
  expect([url, init.method, init.headers["Content-Type"]]).toEqual(["/api/import", "POST", "application/json"])
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Added 11 tasks, 3 lists.There already: 1 task, 1 tag.2 entries could not be read and were left out.",
  )
  expect(mockRefresh).toHaveBeenCalled()
  expect(screen.queryByRole("button", { name: "Add to this account" })).not.toBeInTheDocument()
})

it("says so when there was nothing new", async () => {
  answer(200, { added: none, already: { ...none, tasks: 12 }, unreadable: 0 })
  render(<ImportCard />)
  await choose()
  await userEvent.click(await add())
  expect(await screen.findByRole("status")).toHaveTextContent("Nothing new to add.There already: 12 tasks.")
})

it("does not offer a file that is something else", async () => {
  render(<ImportCard />)
  for (const content of ["not json", '{"items": []}', "null"]) {
    await choose(content)
    expect(await screen.findByRole("alert")).toHaveTextContent("This is not a FocusFlow export.")
    expect(screen.queryByRole("button", { name: "Add to this account" })).not.toBeInTheDocument()
  }
  await choose()
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
})

it("reads the same file again, which may have changed", async () => {
  render(<ImportCard />)
  const same = file(JSON.stringify(data))
  const input = screen.getByLabelText<HTMLInputElement>("Export file")
  await userEvent.upload(input, same)
  expect(await add()).toBeEnabled()
  expect(input.value).toBe("") // or choosing it again would change nothing
})

it("does not read a file that is too large", async () => {
  render(<ImportCard />)
  const big = file("{}")
  Object.defineProperty(big, "size", { value: 20 * 1024 * 1024 + 1 })
  await userEvent.upload(screen.getByLabelText("Export file"), big)
  expect(await screen.findByRole("alert")).toHaveTextContent("The file is larger than 20 MB.")
})

it.each([
  ["what the server says", () => answer(400, { error: "This is not a FocusFlow export." }), "This is not a FocusFlow export."],
  ["a proxy that refuses the size", () => answer(413, "<html>"), "The file is larger than 20 MB."],
  ["an answer that is no answer", () => answer(502, "<html>"), "The import failed. Nothing was added."],
  ["no connection", () => send.mockRejectedValue(new TypeError("Failed to fetch")), "Couldn't reach the server."],
])("shows %s, and can be tried again", async (_name, arrange, message) => {
  arrange()
  render(<ImportCard />)
  await choose()
  await userEvent.click(await add())
  expect(await screen.findByRole("alert")).toHaveTextContent(message)
  expect(await add()).toBeEnabled()
  expect(mockRefresh).not.toHaveBeenCalled()
})
