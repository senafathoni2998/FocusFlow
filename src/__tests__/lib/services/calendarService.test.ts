/**
 * @jest-environment node
 */
import { calendarOf, getCalendarLink, newCalendarLink, stopCalendarLink } from "@/lib/services/calendarService"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = (global as any).__mockPrismaClient

const TOKEN = "aB3_-".padEnd(43, "x")

beforeEach(() => {
  jest.resetAllMocks()
  prisma.task.findMany.mockResolvedValue([])
})

it("makes a link that cannot be guessed, another one every time", async () => {
  const first = await newCalendarLink("u1", "https://flow.example")
  const second = await newCalendarLink("u1", "https://flow.example")
  expect(first).toMatch(/^https:\/\/flow\.example\/api\/calendar\/[A-Za-z0-9_-]{43}\.ics$/)
  expect(second).not.toBe(first)
  const { where, data } = prisma.user.update.mock.calls[1][0]
  expect(where).toEqual({ id: "u1" })
  expect(second).toContain(`/${data.calendarToken}.ics`)
})

it("gives the link there is, or none", async () => {
  prisma.user.findUnique.mockResolvedValueOnce({ calendarToken: "abc" }).mockResolvedValueOnce({ calendarToken: null })
  expect(await getCalendarLink("u1", "https://flow.example")).toBe("https://flow.example/api/calendar/abc.ics")
  expect(await getCalendarLink("u1", "https://flow.example")).toBeNull()
  expect(prisma.user.findUnique.mock.calls[0][0].where).toEqual({ id: "u1" })
})

it("stops one", async () => {
  await stopCalendarLink("u1")
  expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { calendarToken: null } })
})

it("has the open tasks with a date of whoever the token is of, and no steps", async () => {
  prisma.user.findUnique.mockResolvedValue({ id: "u1" })
  prisma.task.findMany.mockResolvedValue([
    { id: "t1", title: "Rent", dueDate: new Date("2026-12-31T00:00"), updatedAt: new Date(), recurrence: null },
  ])
  expect(await calendarOf(TOKEN, "https://flow.example")).toContain("SUMMARY:Rent")
  expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { calendarToken: TOKEN }, select: { id: true } })
  const asked = prisma.task.findMany.mock.calls[0][0]
  expect(asked.where).toEqual({
    userId: "u1", parentTaskId: null, dueDate: { not: null }, status: { notIn: ["completed", "wont-do"] },
  })
  expect(Object.keys(asked.select)).not.toContain("description")
})

it("is nothing for a token that nobody has", async () => {
  prisma.user.findUnique.mockResolvedValue(null)
  expect(await calendarOf(TOKEN, "https://flow.example")).toBeNull()
  // What can be no token is not looked for: the database does not even take a "\0".
  for (const none of ["", "abc", `${TOKEN}x`, TOKEN.replace("x", "\0")]) {
    expect(await calendarOf(none, "https://flow.example")).toBeNull()
  }
  expect(prisma.user.findUnique).toHaveBeenCalledTimes(1)
  expect(prisma.task.findMany).not.toHaveBeenCalled()
})
