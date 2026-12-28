import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import CalendarCard from "@/components/settings/CalendarCard"

jest.mock("@/app/actions/calendar", () => ({ makeCalendarLink: jest.fn(), removeCalendarLink: jest.fn() }))
const { makeCalendarLink, removeCalendarLink } = jest.requireMock("@/app/actions/calendar") as Record<string, jest.Mock>

const LINK = "https://flow.example/api/calendar/abc.ics"
const NEW = "https://flow.example/api/calendar/def.ics"
const button = (name: string) => screen.getByRole("button", { name })
const link = () => screen.getByRole("textbox", { name: "Calendar link" })

beforeEach(() => {
  makeCalendarLink.mockReset().mockResolvedValue({ success: true, link: NEW })
  removeCalendarLink.mockReset().mockResolvedValue({ success: true })
})

it("says who can read it, and makes a link", async () => {
  render(<CalendarCard link={null} />)
  expect(screen.getByText(/Whoever has the link can read the titles of your tasks/)).toBeInTheDocument()
  expect(screen.getByText(/From URL/)).toHaveTextContent("every few hours")
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
  await userEvent.click(button("Make a link"))
  expect(link()).toHaveValue(NEW)
})

it("copies the link", async () => {
  const user = userEvent.setup()
  render(<CalendarCard link={LINK} />)
  expect(link()).toHaveValue(LINK)
  await user.click(button("Copy"))
  expect(await navigator.clipboard.readText()).toBe(LINK)
  expect(screen.getByRole("status")).toHaveTextContent("Copied.")
})

it("says so when the browser will not copy", async () => {
  const user = userEvent.setup()
  render(<CalendarCard link={LINK} />)
  jest.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("not allowed"))
  await user.click(button("Copy"))
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn't copy. Select the link and copy it yourself.")
})

it("makes another one, and stops", async () => {
  render(<CalendarCard link={LINK} />)
  await userEvent.click(button("New link"))
  expect(link()).toHaveValue(NEW)
  await userEvent.click(button("Stop"))
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
  expect(button("Make a link")).toBeInTheDocument()
})

it("keeps the link and says why when it could not", async () => {
  removeCalendarLink.mockRejectedValue(new Error("offline"))
  render(<CalendarCard link={LINK} />)
  await userEvent.click(button("Stop"))
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Couldn't reach the server."))
  expect(link()).toHaveValue(LINK)
})
