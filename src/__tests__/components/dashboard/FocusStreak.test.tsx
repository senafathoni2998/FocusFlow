import { act, render, screen, waitFor } from "@testing-library/react"
import FocusStreak from "@/components/dashboard/FocusStreak"

describe("FocusStreak", () => {
  beforeEach(() => jest.clearAllMocks())

  it("computes the streak from non-empty starts without fetching (card)", async () => {
    render(<FocusStreak starts={[new Date().toISOString()]} />)
    expect(await screen.findByText(/1-day focus streak/i)).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("fetches /api/analytics when no starts are provided (compact)", async () => {
    ;(global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({
        focusSessionStarts: [new Date().toISOString(), new Date().toISOString()],
      }),
    })
    render(<FocusStreak variant="compact" />)

    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith("/api/analytics"))
    expect(await screen.findByText(/1-day focus streak/i)).toBeInTheDocument()
  })

  it("takes an empty history for an answer", async () => {
    render(<FocusStreak starts={[]} />)
    expect(await screen.findByText(/0-day focus streak/i)).toBeInTheDocument()
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it("goes along with the figures of the page", async () => {
    const { rerender } = render(<FocusStreak starts={[]} />)
    expect(await screen.findByText(/0-day focus streak/i)).toBeInTheDocument()
    rerender(<FocusStreak starts={[new Date().toISOString()]} />)
    expect(screen.getByText(/1-day focus streak/i)).toBeInTheDocument()
  })

  it("starts counting again at midnight", () => {
    jest.useFakeTimers({ now: new Date(2026, 11, 28, 23, 59, 30) })
    render(<FocusStreak starts={[new Date(2026, 11, 28, 9).toISOString()]} />)
    expect(screen.getByText(/1 pomodoro today/)).toBeInTheDocument()
    act(() => jest.advanceTimersByTime(60_000))
    expect(screen.getByText(/0 pomodoros today/)).toBeInTheDocument()
    jest.useRealTimers()
  })

  it("says nothing beside the timer of a streak that is none, or that it could not ask for", async () => {
    const { container, rerender } = render(<FocusStreak starts={[]} variant="compact" />)
    expect(container).toBeEmptyDOMElement()

    ;(global.fetch as jest.Mock).mockResolvedValue({ ok: false, json: async () => ({}) })
    rerender(<FocusStreak variant="compact" />)
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
