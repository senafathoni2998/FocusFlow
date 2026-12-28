import { act, renderHook } from "@testing-library/react"
import { useToday } from "@/hooks/useToday"

beforeEach(() => jest.useFakeTimers({ now: new Date(2026, 11, 28, 23, 59, 30) }))
afterEach(() => {
  jest.useRealTimers()
  document.querySelector("[role=dialog]")?.remove()
})

const minute = () => act(() => jest.advanceTimersByTime(60_000))
const openDialog = () => document.body.insertAdjacentHTML("beforeend", '<div role="dialog"></div>')

it("is another day after midnight", () => {
  const { result } = renderHook(() => useToday())
  expect(result.current).toBe("2026-12-28")
  minute()
  expect(result.current).toBe("2026-12-29")
})

it("is right as soon as the page is looked at again", () => {
  const { result } = renderHook(() => useToday())
  jest.setSystemTime(new Date(2026, 11, 29, 8, 0)) // timers stood still: the laptop slept
  act(() => void document.dispatchEvent(new Event("visibilitychange")))
  expect(result.current).toBe("2026-12-29")
})

it("waits for an open dialog, which goes away with the card that it belongs to", () => {
  const { result } = renderHook(() => useToday())
  openDialog()
  minute()
  expect(result.current).toBe("2026-12-28")
  document.querySelector("[role=dialog]")!.remove()
  minute()
  expect(result.current).toBe("2026-12-29")
})

it("stops looking once the page is left", () => {
  const listen = jest.spyOn(document, "addEventListener")
  const stop = jest.spyOn(document, "removeEventListener")
  const others = jest.getTimerCount()
  const { unmount } = renderHook(() => useToday())
  const [, look] = listen.mock.calls.find(([event]) => event === "visibilitychange")!
  expect(jest.getTimerCount()).toBeGreaterThan(others)

  unmount()
  expect(jest.getTimerCount()).toBe(others)
  expect(stop).toHaveBeenCalledWith("visibilitychange", look)
  listen.mockRestore()
  stop.mockRestore()
})

it("is known from the start, whatever is open", () => {
  openDialog()
  expect(renderHook(() => useToday()).result.current).toBe("2026-12-28")
})
