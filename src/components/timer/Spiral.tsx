/** How far round a session is, on the spiral of the app's mark (ui/Mark.tsx). */

const SIZE = 288
const STEPS = 220

interface Point {
  x: number
  y: number
  /** Half the width of the line here, across it. */
  dx: number
  dy: number
  /** How long the line is up to here. */
  length: number
}

/** From the outside in, and thinner on the way. */
const LINE: Point[] = (() => {
  const at = (i: number) => {
    const t = (Math.min(Math.max(i, 0), STEPS) / STEPS) * 0.985
    const radius = SIZE * 0.43 * (1 - t) ** 0.92
    const turn = Math.PI + 3.7 * Math.PI * t
    return { x: SIZE / 2 + radius * Math.cos(turn), y: SIZE / 2 + radius * Math.sin(turn), half: SIZE * (0.065 - 0.0425 * t) }
  }
  let length = 0
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const [before, here, after] = [at(i - 1), at(i), at(i + 1)]
    length += Math.hypot(here.x - before.x, here.y - before.y)
    const long = Math.hypot(after.x - before.x, after.y - before.y)
    return {
      x: here.x,
      y: here.y,
      dx: (-(after.y - before.y) / long) * here.half,
      dy: ((after.x - before.x) / long) * here.half,
      length,
    }
  })
})()

/** The outline of the first part of it, 0 to 1, with round ends. Empty for none. */
export function spiralPath(part: number): string {
  const until = LINE[STEPS].length * Math.min(Math.max(part, 0), 1)
  const points = part > 0 ? LINE.filter((point, i) => i < 2 || point.length <= until) : []
  if (points.length === 0) return ""
  const near = (n: number) => Math.round(n * 10) / 10
  const outer = points.map((p) => `${near(p.x + p.dx)} ${near(p.y + p.dy)}`)
  const inner = points.map((p) => `${near(p.x - p.dx)} ${near(p.y - p.dy)}`).reverse()
  const cap = (p: Point) => near(Math.hypot(p.dx, p.dy))
  const [first, last] = [cap(points[0]), cap(points[points.length - 1])]
  return `M${outer.join("L")}A${last} ${last} 0 0 0 ${inner.join("L")}A${first} ${first} 0 0 0 ${outer[0]}Z`
}

const WHOLE = spiralPath(1)

export default function Spiral({ part, className }: { part: number; className: string }) {
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" className="h-full w-full">
      <path d={WHOLE} fill="currentColor" className="text-gray-300" />
      <path d={spiralPath(part)} fill="currentColor" className={className} data-part={part.toFixed(2)} />
    </svg>
  )
}
