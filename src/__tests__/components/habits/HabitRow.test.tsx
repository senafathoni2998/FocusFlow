import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import HabitRow from "@/components/habits/HabitRow"
import { LanguageProvider } from "@/lib/i18n/client"
import type { Habit } from "@/types/habit"

const mk = (o: Partial<Habit> = {}): Habit => ({
  id: "h1",
  name: o.name ?? "Read",
  icon: "📖",
  color: "primary",
  frequencyType: o.frequencyType ?? "daily",
  weekdays: o.weekdays ?? [],
  weeklyTarget: o.weeklyTarget ?? 1,
  goalType: o.goalType ?? "achieve",
  targetAmount: o.targetAmount ?? 1,
  unit: o.unit ?? null,
  archived: false,
  checkIns: o.checkIns ?? [],
})

const noop = () => {}

describe("HabitRow", () => {
  it("renders the name and streak", () => {
    render(<HabitRow habit={mk({ name: "Read" })} onCheckIn={noop} onEdit={noop} onDelete={noop} onOpenDetail={noop} />)
    expect(screen.getByText("Read")).toBeInTheDocument()
    expect(screen.getByText(/0d/)).toBeInTheDocument()
  })

  it("achieve: toggle counts one when not done", async () => {
    const onCheckIn = jest.fn()
    render(<HabitRow habit={mk()} onCheckIn={onCheckIn} onEdit={noop} onDelete={noop} onOpenDetail={noop} />)
    await userEvent.click(screen.getByRole("button", { name: /^Mark done today/ }))
    expect(onCheckIn).toHaveBeenCalledWith({ delta: 1 })
  })

  it("amount: shows progress and the + button counts one", async () => {
    const onCheckIn = jest.fn()
    render(
      <HabitRow habit={mk({ goalType: "amount", targetAmount: 8, unit: "cups" })} onCheckIn={onCheckIn} onEdit={noop} onDelete={noop} onOpenDetail={noop} />
    )
    expect(screen.getByText(/0\/8 cups/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /^Increase/ }))
    expect(onCheckIn).toHaveBeenCalledWith({ delta: 1 })
  })

  it("amount: the number itself is a way to type in how much", async () => {
    const onCheckIn = jest.fn()
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
    const habit = mk({ goalType: "amount", targetAmount: 10_000, unit: "steps", checkIns: [{ id: "c1", date: `${today}T00:00:00.000Z`, amount: 3000 }] })
    render(<HabitRow habit={habit} onCheckIn={onCheckIn} onEdit={noop} onDelete={noop} onOpenDetail={noop} />)
    await userEvent.click(screen.getByRole("button", { name: /^3,000\/10,000 steps/ }))
    await userEvent.type(screen.getByLabelText("Amount (steps)"), "7500")
    await userEvent.click(screen.getByRole("button", { name: "Make it 7,500 steps" }))
    expect(onCheckIn).toHaveBeenCalledWith({ amount: 7500 }, today)
  })

  it("writes decimals as the language does", () => {
    const habit = mk({ goalType: "amount", targetAmount: 2.5, unit: "liter" })
    render(
      <LanguageProvider language="id">
        <HabitRow habit={habit} onCheckIn={noop} onEdit={noop} onDelete={noop} onOpenDetail={noop} />
      </LanguageProvider>
    )
    expect(screen.getByText(/0\/2,5 liter/)).toBeInTheDocument()
  })

  it("clicking the name opens the detail panel", async () => {
    const onOpenDetail = jest.fn()
    render(<HabitRow habit={mk({ name: "Read" })} onCheckIn={noop} onEdit={noop} onDelete={noop} onOpenDetail={onOpenDetail} />)
    await userEvent.click(screen.getByRole("button", { name: "Read" }))
    expect(onOpenDetail).toHaveBeenCalled()
  })

  it("weekly: shows a week streak unit and this-week progress", () => {
    render(
      <HabitRow
        habit={mk({ frequencyType: "weekly", weeklyTarget: 3 })}
        onCheckIn={noop}
        onEdit={noop}
        onDelete={noop}
        onOpenDetail={noop}
      />
    )
    expect(screen.getByText(/0w/)).toBeInTheDocument()
    expect(screen.getByText(/0\/3 this week/)).toBeInTheDocument()
  })
})
