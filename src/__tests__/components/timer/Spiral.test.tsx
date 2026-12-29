import { render } from "@testing-library/react"
import Spiral, { spiralPath } from "@/components/timer/Spiral"

/** The points of an outline, and how far each is from the middle. */
const distances = (path: string) =>
  [...path.matchAll(/(?:M|L|A[\d.]+ [\d.]+ 0 0 0 )([\d.]+) ([\d.]+)/g)].map(([, x, y]) => Math.hypot(Number(x) - 144, Number(y) - 144))

it("is not there before the start, and all of it at the end", () => {
  expect(spiralPath(0)).toBe("")
  expect(spiralPath(1.2)).toBe(spiralPath(1))
  expect(spiralPath(0.001)).not.toBe("") // something to see from the first second on
})

it("grows with the time, from the outside in", () => {
  const parts = [0.1, 0.4, 0.7, 1].map(spiralPath)
  const lengths = parts.map((path) => distances(path).length)
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b))
  const closest = parts.map((path) => Math.min(...distances(path)))
  expect(closest).toEqual([...closest].sort((a, b) => b - a))
  expect(distances(parts[0])[0]).toBeGreaterThan(100)
  expect(closest[3]).toBeLessThan(20)
  // It stays inside of its square.
  expect(Math.max(...distances(parts[3]))).toBeLessThan(144)
})

it("shows how much of the session is over, in the colour of what it is", () => {
  const { container } = render(<Spiral part={0.5} className="text-success-600" />)
  const [, done] = container.querySelectorAll("path")
  expect(done).toHaveAttribute("d", spiralPath(0.5))
  expect(done).toHaveClass("text-success-600")
})
