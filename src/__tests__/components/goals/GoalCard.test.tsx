import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import GoalCard from "@/components/goals/GoalCard"
import { LanguageProvider } from "@/lib/i18n/client"
import type { Goal } from "@/types/goal"

const mk = (o: Partial<Goal> = {}): Goal => ({
  id: "g1",
  title: o.title ?? "Read",
  icon: "🎯",
  color: "primary",
  progressType: o.progressType ?? "manual",
  targetValue: o.targetValue ?? null,
  currentValue: o.currentValue ?? 0,
  unit: o.unit ?? null,
  manualProgress: o.manualProgress ?? 0,
  targetDate: o.targetDate ?? null,
  status: o.status ?? "active",
  taskTotal: o.taskTotal,
  taskCompleted: o.taskCompleted,
})

const noop = () => {}
const handlers = { onAdjust: noop, onSetStatus: noop, onEdit: noop, onDelete: noop, onOpenDetail: noop }

describe("GoalCard", () => {
  it("renders the title and manual percent", () => {
    render(<GoalCard goal={mk({ title: "Read", manualProgress: 40 })} {...handlers} />)
    expect(screen.getByText("Read")).toBeInTheDocument()
    expect(screen.getByText("40%")).toBeInTheDocument()
  })

  it("increase steps a manual goal by +10", async () => {
    const onAdjust = jest.fn()
    render(<GoalCard goal={mk()} {...handlers} onAdjust={onAdjust} />)
    await userEvent.click(screen.getByRole("button", { name: "Increase progress" }))
    expect(onAdjust).toHaveBeenCalledWith(10)
  })

  it("writes decimals as the language does", () => {
    const goal = mk({ progressType: "numeric", currentValue: 42.25, targetValue: 100, unit: "km" })
    const { unmount } = render(<GoalCard goal={goal} {...handlers} />)
    expect(screen.getByText(/42\.25\/100 km/)).toBeInTheDocument()
    unmount()
    render(<LanguageProvider language="id"><GoalCard goal={goal} {...handlers} /></LanguageProvider>)
    expect(screen.getByText(/42,25\/100 km/)).toBeInTheDocument()
  })

  it("a numeric goal shows current/target and steps by 1", async () => {
    const onAdjust = jest.fn()
    render(
      <GoalCard goal={mk({ progressType: "numeric", currentValue: 3, targetValue: 12, unit: "books" })} {...handlers} onAdjust={onAdjust} />
    )
    expect(screen.getByText(/3\/12 books/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Increase progress" }))
    expect(onAdjust).toHaveBeenCalledWith(1)
  })

  it("the achieve toggle marks the goal achieved", async () => {
    const onSetStatus = jest.fn()
    render(<GoalCard goal={mk()} {...handlers} onSetStatus={onSetStatus} />)
    await userEvent.click(screen.getByRole("button", { name: "Mark achieved" }))
    expect(onSetStatus).toHaveBeenCalledWith("achieved")
  })

  it("the Archive button archives the goal", async () => {
    const onSetStatus = jest.fn()
    render(<GoalCard goal={mk()} {...handlers} onSetStatus={onSetStatus} />)
    await userEvent.click(screen.getByRole("button", { name: "Archive" }))
    expect(onSetStatus).toHaveBeenCalledWith("archived")
  })

  it("clicking the title opens the detail panel", async () => {
    const onOpenDetail = jest.fn()
    render(<GoalCard goal={mk({ title: "Read" })} {...handlers} onOpenDetail={onOpenDetail} />)
    await userEvent.click(screen.getByRole("button", { name: "Read" }))
    expect(onOpenDetail).toHaveBeenCalled()
  })

  it("an achieved goal shows the badge and can be reactivated", async () => {
    const onSetStatus = jest.fn()
    render(<GoalCard goal={mk({ status: "achieved" })} {...handlers} onSetStatus={onSetStatus} />)
    expect(screen.getByText("✓ Achieved")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Reactivate" }))
    expect(onSetStatus).toHaveBeenCalledWith("active")
  })

  it("a tasks-progress goal shows X/Y tasks and hides the manual +/- buttons", () => {
    render(
      <GoalCard goal={mk({ progressType: "tasks", taskCompleted: 2, taskTotal: 5 })} {...handlers} />
    )
    expect(screen.getByText(/2\/5 tasks/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Increase progress" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Decrease progress" })).not.toBeInTheDocument()
    // the achieve toggle is still available
    expect(screen.getByRole("button", { name: "Mark achieved" })).toBeInTheDocument()
  })
})

it("says whether it is on pace, and marks on the bar where it would be", () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 16, 9) })
  const reading = (done: number) => ({
    ...mk({ progressType: "numeric", targetValue: 12, currentValue: done, unit: "books", targetDate: "2026-12-31T00:00:00.000Z" }),
    createdAt: new Date(2026, 11, 1),
  })
  const { rerender } = render(<GoalCard goal={reading(3)} {...handlers} />)
  expect(screen.getByText("3 books behind, done by Sat, Jan 30 2027 at this pace")).toBeInTheDocument()
  expect(screen.getByTitle("Where it would be today to be in time")).toHaveStyle({ left: "50%" })
  rerender(<GoalCard goal={reading(6)} {...handlers} />)
  expect(screen.getByText("on pace")).toBeInTheDocument()
  jest.useRealTimers()
})
