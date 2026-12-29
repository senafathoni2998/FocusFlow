import { render, screen } from "@testing-library/react"
import { redirect } from "next/navigation"
import TodayPage from "@/app/today/page"

jest.mock("next/navigation", () => ({ redirect: jest.fn(() => { throw new Error("NEXT_REDIRECT") }) }))
jest.mock("@/lib/auth", () => ({ auth: jest.fn() }))
jest.mock("@/lib/services/taskService", () => ({ tasksForToday: jest.fn() }))
jest.mock("@/lib/services/sessionService", () => ({ focusToday: jest.fn().mockResolvedValue(50) }))
jest.mock("@/lib/services/profileService", () => ({ getSettings: jest.fn().mockResolvedValue({ focusGoalMin: 120 }) }))
jest.mock("@/lib/services/reviewService", () => ({ undecided: jest.fn().mockResolvedValue([{}, {}]) }))
jest.mock("@/app/actions/lists", () => ({ getLists: jest.fn().mockResolvedValue([]) }))
jest.mock("@/app/actions/habits", () => ({ getHabits: jest.fn().mockResolvedValue([]) }))
jest.mock("next/headers", () => ({
  headers: async () => new Map(),
  cookies: async () => new Map([["utc-offset", { value: "420" }]]), // Jakarta
}))
jest.mock("@/components/today/TodayView", () => ({
  __esModule: true,
  default: (props: unknown) => <pre data-testid="today">{JSON.stringify(props)}</pre>,
}))
const { auth } = jest.requireMock("@/lib/auth") as { auth: jest.Mock }
const { tasksForToday } = jest.requireMock("@/lib/services/taskService") as { tasksForToday: jest.Mock }

beforeEach(() => {
  auth.mockResolvedValue({ user: { id: "u1" } })
  jest.useFakeTimers({ now: new Date("2026-12-27T17:15:00Z"), doNotFake: ["nextTick", "setImmediate"] })
})
afterEach(() => jest.useRealTimers())

it("is about the day it is where the user is", async () => {
  tasksForToday.mockResolvedValue([
    { id: "t1", dueDate: new Date(2026, 11, 28), completedAt: new Date("2026-12-27T17:05:00Z") },
    { id: "t2", dueDate: null, completedAt: null },
  ])
  render(await TodayPage())
  expect(JSON.parse(screen.getByTestId("today").textContent!)).toMatchObject({
    day: "2026-12-28",
    focus: { done: 50, goal: 120 },
    toDecide: 2,
    tasks: [
      { dueDate: "2026-12-28T00:00", completedAt: "2026-12-28T00:05:00" },
      { dueDate: null, completedAt: null },
    ],
  })
  expect(tasksForToday).toHaveBeenCalledWith("u1", expect.objectContaining({ now: new Date(2026, 11, 28, 0, 15) }))
})

it("does not say that nothing is due when it could not find out", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  tasksForToday.mockRejectedValue(new Error("db down"))
  render(await TodayPage())
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load your tasks. Reload the page to try again.")
  expect(screen.queryByTestId("today")).not.toBeInTheDocument()
})

it("sends anybody else to sign in", async () => {
  auth.mockResolvedValue(null)
  await expect(TodayPage()).rejects.toThrow("NEXT_REDIRECT")
  expect(redirect).toHaveBeenCalledWith("/auth/signin")
})
