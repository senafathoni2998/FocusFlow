import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import AccountCard from "@/components/settings/AccountCard"

const mockRefresh = jest.fn()
jest.mock("next/navigation", () => ({
  ...jest.requireActual("next/dist/client/components/unrecognized-action-error"),
  useRouter: () => ({ refresh: mockRefresh }),
}))
jest.mock("@/app/actions/settings", () => ({ saveSettings: jest.fn() }))
jest.mock("@/lib/pushClient", () => ({ currentEndpoint: jest.fn() }))
const { saveSettings } = jest.requireMock("@/app/actions/settings") as { saveSettings: jest.Mock }
const { currentEndpoint } = jest.requireMock("@/lib/pushClient") as { currentEndpoint: jest.Mock }

const fetch = jest.fn()
const answers = (status: number, body: unknown) => fetch.mockResolvedValue({ status, json: async () => body })
const asked = () => fetch.mock.calls.map(([url, { method, body }]) => [method, url, JSON.parse(body)])

beforeEach(() => {
  global.fetch = fetch.mockReset()
  answers(200, { success: true })
  mockRefresh.mockReset()
  saveSettings.mockReset().mockResolvedValue({ success: true })
  currentEndpoint.mockReset().mockResolvedValue("https://push/me")
  render(<AccountCard name="Dewi" email="a@b.co" />)
})
const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text)
const button = (name: string) => screen.getByRole("button", { name })

it("saves the name while it is typed, without the spaces around it", async () => {
  await type("Name", " A ")
  await waitFor(() => expect(saveSettings).toHaveBeenCalledWith({ name: "Dewi A" }), { timeout: 2000 })
})

it("changes the password, and says that the other devices are signed out", async () => {
  expect(button("Change password")).toBeDisabled()
  await type("Current password", "the old one")
  await type("New password", "a better one")
  await userEvent.click(button("Change password"))
  expect(asked()).toEqual([
    ["POST", "/api/sign-out-others", { password: "the old one", newPassword: "a better one", keep: "https://push/me" }],
  ])
  expect(await screen.findByText("Your password is changed. Every other device is signed out.")).toBeInTheDocument()
  expect(screen.getByLabelText("Current password")).toHaveValue("")
  expect(screen.getByLabelText("New password")).toHaveValue("")
  expect(mockRefresh).toHaveBeenCalledTimes(1) // the calendar link is gone
})

it("signs out the others alone, also where there are no notifications", async () => {
  currentEndpoint.mockRejectedValue(new Error("no service worker"))
  await type("Current password", "the old one")
  await type("New password", "not meant now")
  await userEvent.click(button("Only sign out other devices"))
  expect(asked()).toEqual([["POST", "/api/sign-out-others", { password: "the old one" }]])
  expect(await screen.findByText("Every other device is signed out.")).toBeInTheDocument()
})

it.each([
  ["that the password is wrong", () => answers(401, { error: "Invalid password" }), "Invalid password"],
  ["that it failed, when a proxy answers", () => fetch.mockResolvedValue({ status: 502, json: () => Promise.reject(new SyntaxError()) }), "Could not change that. Try again."],
  ["that there is no connection", () => fetch.mockRejectedValue(new TypeError("Failed to fetch")), "Couldn't reach the server."],
])("says %s, and keeps what was typed", async (_, given, said) => {
  given()
  await type("Current password", "a guess")
  await userEvent.click(button("Only sign out other devices"))
  expect(await screen.findByRole("alert")).toHaveTextContent(said)
  expect(screen.getByLabelText("Current password")).toHaveValue("a guess")
  expect(button("Only sign out other devices")).toBeEnabled()
  expect(mockRefresh).not.toHaveBeenCalled()
})
