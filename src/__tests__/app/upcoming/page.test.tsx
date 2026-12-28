import { render, screen } from "@testing-library/react"
import { redirect } from "next/navigation"
import UpcomingPage from "@/app/upcoming/page"

jest.mock("next/navigation", () => ({ redirect: jest.fn(() => { throw new Error("NEXT_REDIRECT") }) }))
jest.mock("@/lib/auth", () => ({ auth: jest.fn() }))
jest.mock("@/lib/services/taskService", () => ({ tasksToPlan: jest.fn(), doneToday: jest.fn() }))
jest.mock("@/lib/services/profileService", () => ({ getSettings: jest.fn() }))
jest.mock("@/app/actions/lists", () => ({ getLists: jest.fn().mockResolvedValue([]) }))
jest.mock("next/headers", () => ({
  headers: async () => new Map(),
  cookies: async () => new Map([["utc-offset", { value: "420" }]]), // Jakarta
}))
jest.mock("@/components/upcoming/UpcomingView", () => ({
  __esModule: true,
  default: (props: unknown) => <pre data-testid="view">{JSON.stringify(props)}</pre>,
}))
const { auth } = jest.requireMock("@/lib/auth") as { auth: jest.Mock }
const tasks = jest.requireMock("@/lib/services/taskService") as Record<string, jest.Mock>
const { getSettings } = jest.requireMock("@/lib/services/profileService") as { getSettings: jest.Mock }

afterEach(() => jest.useRealTimers())

it("is about the week of the user, and what is left of their day", async () => {
  // Three in the afternoon on Monday the 28th in Jakarta: half of the day is over.
  jest.useFakeTimers({ now: new Date("2026-12-28T08:00:00Z"), doNotFake: ["nextTick", "setImmediate"] })
  auth.mockResolvedValue({ user: { id: "u1" } })
  tasks.tasksToPlan.mockResolvedValue([{ id: "t1", dueDate: new Date(2026, 11, 28) }])
  tasks.doneToday.mockResolvedValue(30)
  getSettings.mockResolvedValue({ dayMinutes: [0, 240, 60, 60, 60, 60, 0] })
  render(await UpcomingPage())
  expect(JSON.parse(screen.getByTestId("view").textContent!)).toMatchObject({
    day: "2026-12-28",
    tasks: [{ id: "t1", dueDate: "2026-12-28T00:00" }],
    dayMinutes: [0, 240, 60, 60, 60, 60, 0],
    leftToday: 120,
  })
})

it("sends anybody else to sign in", async () => {
  auth.mockResolvedValue(null)
  await expect(UpcomingPage()).rejects.toThrow("NEXT_REDIRECT")
  expect(redirect).toHaveBeenCalledWith("/auth/signin")
})
