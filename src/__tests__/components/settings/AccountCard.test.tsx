import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import AccountCard from "@/components/settings/AccountCard"

jest.mock("@/app/actions/account", () => ({ signOutOthers: jest.fn() }))
jest.mock("@/app/actions/settings", () => ({ saveSettings: jest.fn() }))
jest.mock("@/lib/pushClient", () => ({ currentEndpoint: jest.fn() }))
const { signOutOthers } = jest.requireMock("@/app/actions/account") as { signOutOthers: jest.Mock }
const { saveSettings } = jest.requireMock("@/app/actions/settings") as { saveSettings: jest.Mock }
const { currentEndpoint } = jest.requireMock("@/lib/pushClient") as { currentEndpoint: jest.Mock }

beforeEach(() => {
  signOutOthers.mockReset().mockResolvedValue({ success: true })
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
  expect(signOutOthers).toHaveBeenCalledWith({ password: "the old one", newPassword: "a better one", keep: "https://push/me" })
  expect(await screen.findByText("Your password is changed. Every other device is signed out.")).toBeInTheDocument()
  expect(screen.getByLabelText("Current password")).toHaveValue("")
  expect(screen.getByLabelText("New password")).toHaveValue("")
})

it("signs out the others alone, also where there are no notifications", async () => {
  currentEndpoint.mockRejectedValue(new Error("no service worker"))
  await type("Current password", "the old one")
  await type("New password", "not meant now")
  await userEvent.click(button("Only sign out other devices"))
  expect(signOutOthers).toHaveBeenCalledWith({ password: "the old one", newPassword: undefined, keep: undefined })
  expect(await screen.findByText("Every other device is signed out.")).toBeInTheDocument()
})

it("says what is wrong, and keeps what was typed", async () => {
  signOutOthers.mockResolvedValue({ error: "Invalid password" })
  await type("Current password", "a guess")
  await userEvent.click(button("Only sign out other devices"))
  expect(await screen.findByRole("alert")).toHaveTextContent("Invalid password")
  expect(screen.getByLabelText("Current password")).toHaveValue("a guess")
})
