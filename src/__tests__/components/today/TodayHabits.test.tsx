import { render, screen } from "@testing-library/react"
import { LanguageProvider } from "@/lib/i18n/client"
import type { Habit } from "@/types/habit"

jest.mock("@/hooks/useHabitCheckIn", () => ({
  useHabitCheckIn: (habits: Habit[]) => ({ habits, checkIn: jest.fn(), busyId: null }),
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
