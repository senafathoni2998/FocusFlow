/**
 * @jest-environment node
 */
import { makeCalendarLink, removeCalendarLink } from "@/app/actions/calendar"
import { auth } from "@/lib/auth"
import { newCalendarLink, stopCalendarLink } from "@/lib/services/calendarService"

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }))
jest.mock("next/headers", () => ({ headers: async () => new Headers({ host: "flow.example" }) }))
jest.mock("@/lib/services/calendarService", () => ({ newCalendarLink: jest.fn(), stopCalendarLink: jest.fn() }))

const signedIn = (id: string | null) => (auth as jest.Mock).mockResolvedValue(id && { user: { id } })

beforeEach(() => {
  jest.resetAllMocks()
  delete process.env.AUTH_URL
  delete process.env.NEXTAUTH_URL
  ;(newCalendarLink as jest.Mock).mockResolvedValue("https://flow.example/api/calendar/abc.ics")
})

it("needs somebody who is signed in", async () => {
  signedIn(null)
  expect(await makeCalendarLink()).toEqual({ error: "Unauthorized" })
  expect(await removeCalendarLink()).toEqual({ error: "Unauthorized" })
  expect(newCalendarLink).not.toHaveBeenCalled()
  expect(stopCalendarLink).not.toHaveBeenCalled()
})

it("makes and stops the link of whoever asks", async () => {
  signedIn("u1")
  expect(await makeCalendarLink()).toEqual({ success: true, link: "https://flow.example/api/calendar/abc.ics" })
  expect(newCalendarLink).toHaveBeenCalledWith("u1", "https://flow.example")
  expect(await removeCalendarLink()).toEqual({ success: true })
  expect(stopCalendarLink).toHaveBeenCalledWith("u1")
})

it("says when it did not work", async () => {
  signedIn("u1")
  ;(newCalendarLink as jest.Mock).mockRejectedValue(new Error("db"))
  ;(stopCalendarLink as jest.Mock).mockRejectedValue(new Error("db"))
  expect(await makeCalendarLink()).toEqual({ error: "Could not make a link. Try again." })
  expect(await removeCalendarLink()).toEqual({ error: "Could not stop the link. Try again." })
})
