import { act, render, screen } from "@testing-library/react"
import HabitsWidget from "@/components/dashboard/HabitsWidget"
import type { Habit } from "@/types/habit"

jest.mock("next/link", () => {
  return function MockLink({ href, children }: any) {
    return <a href={href}>{children}</a>
  }
})

const mk = (o: Partial<Habit> = {}): Habit => ({
  id: o.id ?? "h1",
  name: o.name ?? "Read",
  icon: "📖",
  color: "primary",
  frequencyType: o.frequencyType ?? "daily",
  weekdays: o.weekdays ?? [],
  weeklyTarget: o.weeklyTarget ?? 1,
  goalType: "achieve",
  targetAmount: 1,
  unit: null,
  archived: false,
  checkIns: o.checkIns ?? [],
})

describe("HabitsWidget", () => {
  it("shows an empty state with no habits", () => {
    render(<HabitsWidget habits={[]} />)
    expect(screen.getByText(/No habits yet/)).toBeInTheDocument()
  })

  it("renders the active habits", () => {
    render(<HabitsWidget habits={[mk({ id: "h1", name: "Read" }), mk({ id: "h2", name: "Run" })]} />)
    expect(screen.getByText("Read")).toBeInTheDocument()
    expect(screen.getByText("Run")).toBeInTheDocument()
  })

  it("links to the habits page", () => {
    render(<HabitsWidget habits={[mk()]} />)
    expect(screen.getByRole("link", { name: /View all/ })).toHaveAttribute("href", "/habits")
  })

  it("has everything to do again after midnight", () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 23, 59, 30) })
    render(<HabitsWidget habits={[mk({ checkIns: [{ date: "2026-12-28", amount: 1 }] })]} />)
    expect(screen.getByText("✓")).toBeInTheDocument()
    act(() => jest.advanceTimersByTime(60_000))
    expect(screen.getByText("○")).toBeInTheDocument()
    jest.useRealTimers()
  })

  it("shows a week streak unit for weekly habits", () => {
    render(<HabitsWidget habits={[mk({ frequencyType: "weekly", weeklyTarget: 3 })]} />)
    expect(screen.getByText(/0w/)).toBeInTheDocument()
  })
})
