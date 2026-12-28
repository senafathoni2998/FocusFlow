/**
 * @jest-environment node
 */
import { GET } from "@/app/api/calendar/[file]/route"
import { calendarOf } from "@/lib/services/calendarService"

jest.mock("@/lib/services/calendarService", () => ({ calendarOf: jest.fn() }))
const feed = calendarOf as jest.Mock

const get = (file: string) =>
  GET({ headers: new Headers({ host: "flow.example" }) } as Request, { params: Promise.resolve({ file }) })

beforeEach(() => feed.mockReset().mockResolvedValue("BEGIN:VCALENDAR\r\n"))

it("serves the calendar of the token, to whoever has it", async () => {
  delete process.env.AUTH_URL
  delete process.env.NEXTAUTH_URL
  const res = await get("abc_-1.ics")
  expect(res.status).toBe(200)
  expect(res.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8")
  expect(res.headers.get("Cache-Control")).toBe("private, max-age=900")
  expect(await res.text()).toBe("BEGIN:VCALENDAR\r\n")
  expect(feed).toHaveBeenCalledWith("abc_-1", "https://flow.example")
})

it("answers an empty 404 for a token that nobody has, or another kind of file", async () => {
  feed.mockResolvedValue(null)
  for (const file of ["abc.ics", "abc", "abc.json"]) {
    const res = await get(file)
    expect(res.status).toBe(404)
    expect(await res.text()).toBe("")
  }
  expect(feed).toHaveBeenCalledTimes(1)
})
