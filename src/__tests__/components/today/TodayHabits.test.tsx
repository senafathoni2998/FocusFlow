import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { LanguageProvider } from "@/lib/i18n/client"
import type { Habit } from "@/types/habit"

const mockCheckIn = jest.fn()
jest.mock("@/hooks/useHabitCheckIn", () => ({
  useHabitCheckIn: (habits: Habit[]) => ({ habits, checkIn: mockCheckIn, busyId: null }),
}))

import TodayHabits from "@/components/today/TodayHabits"

const water: Habit = {
  id: "h1",
  name: "Drink water",
  icon: "💧",
  color: "primary",
  frequencyType: "daily",
  weekdays: [],
  weeklyTarget: 1,
  goalType: "amount",
  targetAmount: 2.5,
  unit: "liter",
  archived: false,
  checkIns: [{ id: "c1", date: new Date(Date.UTC(2026, 11, 29)), amount: 1.5 }],
}

it.each([
  ["en", "1.5/2.5 liter"],
  ["id", "1,5/2,5 liter"],
] as const)("writes the amounts of today as the language does (%s)", (language, amounts) => {
  render(<LanguageProvider language={language}><TodayHabits habits={[water]} today="2026-12-29" say={() => {}} /></LanguageProvider>)
  expect(screen.getByText(amounts)).toBeInTheDocument()
})

it("counts one with a button, and any amount by typing it", async () => {
  render(<TodayHabits habits={[water]} today="2026-12-29" say={() => {}} />)
  await userEvent.click(screen.getByRole("button", { name: "Increase Drink water" }))
  await userEvent.click(screen.getByRole("button", { name: /^1\.5\/2\.5 liter/ }))
  await userEvent.type(screen.getByLabelText("Amount (liter)"), "0.25{Enter}")
  expect(mockCheckIn.mock.calls).toEqual([["h1", { delta: 1 }], ["h1", { delta: 0.25 }, "2026-12-29"]])
})
