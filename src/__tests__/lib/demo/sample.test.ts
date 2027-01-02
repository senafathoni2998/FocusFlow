/**
 * @jest-environment node
 *
 * What a visitor of the demo finds: at every time of the week, and from anywhere.
 */
import { sampleFor, type Sample } from "@/lib/demo/sample"
import { localDayKey } from "@/lib/habitStats"
import { userClock } from "@/lib/userClock"

let mockAhead = 0
jest.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-utc-offset": String(mockAhead) }),
  cookies: async () => ({ get: () => undefined }),
}))

const MINUTE = 60_000
afterEach(() => jest.useRealTimers())

/** A demo that starts at that moment, where the clock is so many minutes ahead of UTC. */
async function startedAt(moment: Date, ahead: number, language: "en" | "id" = "en") {
  jest.useFakeTimers({ now: moment })
  mockAhead = ahead
  const clock = await userClock()
  const midnight = new Date(clock.now.getFullYear(), clock.now.getMonth(), clock.now.getDate())
  return { sample: sampleFor(language, clock, "u1"), today: localDayKey(midnight), began: clock.momentOf(midnight) }
}

// Five past midnight, three, six ... of every day of a week, in Los Angeles, London, Jakarta and on Kiribati.
const MOMENTS = [-480, 0, 420, 840].flatMap((ahead) =>
  Array.from({ length: 56 }, (_, i) => [new Date(Date.UTC(2027, 0, 4, i * 3, 5) - ahead * MINUTE), ahead] as const),
)
const dayOf = (date: unknown) => localDayKey(date as Date)
const open = ({ tasks }: Sample) => tasks.filter((t) => !t.parentTaskId && t.status !== "completed")

it("is as much as on the pictures, whenever somebody comes", async () => {
  for (const [moment, ahead] of MOMENTS) {
    const { sample, today } = await startedAt(moment, ahead)
    const { lists, tags, goals, habits, tasks, views } = sample
    expect([lists, tags, goals, habits, tasks, views].map((rows) => rows.length)).toEqual([4, 7, 4, 5, 47, 2])
    expect(open(sample).filter((t) => t.dueDate && dayOf(t.dueDate) < today)).toHaveLength(2)
    expect(open(sample).filter((t) => t.dueDate && dayOf(t.dueDate) === today)).toHaveLength(5)
  }
})

it("has nothing that was finished later than now, or reminds of what is over", async () => {
  for (const [moment, ahead] of MOMENTS) {
    const { sample, today, began } = await startedAt(moment, ahead)
    const now = moment.getTime()
    const finished = sample.tasks.filter((t) => t.status === "completed").map((t) => (t.completedAt as Date).getTime())
    expect(Math.max(...finished)).toBeLessThanOrEqual(now)
    // Three of today, with two steps of a task, also right after midnight.
    expect(finished.filter((at) => at >= began.getTime())).toHaveLength(5)
    expect(sample.checkIns.every((c) => (c.date as Date).toISOString().slice(0, 10) <= today)).toBe(true)

    const sessions = sample.sessions
      .map((s) => [(s.startTime as Date).getTime(), (s.endTime as Date).getTime()])
      .sort(([a], [b]) => a - b)
    expect(sessions.at(-1)![1]).toBeLessThanOrEqual(now)
    expect(sessions.every(([start, end], i) => end > start && (i === 0 || start >= sessions[i - 1][1]))).toBe(true)

    const rings = sample.reminders.map((r) => (r.triggerAt as Date).getTime() - now).sort((a, b) => a - b)
    expect(rings).toEqual([10 * MINUTE, 120 * MINUTE])
  }
})

it("has one working day ahead that is too full, to see what Upcoming says to that", async () => {
  for (const [moment, ahead] of MOMENTS) {
    const { sample, today } = await startedAt(moment, ahead)
    const planned: Record<string, number> = {}
    for (const t of open(sample)) if (t.dueDate) planned[dayOf(t.dueDate)] = (planned[dayOf(t.dueDate)] ?? 0) + (t.timeEstimateMin ?? 0)
    const tooFull = Object.keys(planned).filter((day) => {
      const room = (sample.user.dayMinutes as number[])[new Date(`${day}T00:00`).getDay()]
      return day > today && planned[day] > room
    })
    expect(tooFull).toHaveLength(1)
    expect([0, 6]).not.toContain(new Date(`${tooFull[0]}T00:00`).getDay())
  }
})

it("took no longer for a task than it was thought to take, and nothing after it was finished", async () => {
  for (const [moment, ahead] of MOMENTS) {
    const { tasks, sessions, lists } = (await startedAt(moment, ahead)).sample
    const desk = lists.filter((l) => l.name !== "Home").map((l) => l.id)
    for (const task of tasks) {
      const its = sessions.filter((s) => s.taskId === task.id)
      if (!desk.includes(task.listId ?? "")) expect(its).toEqual([]) // nobody sets a timer to pick up a parcel
      if (task.timeEstimateMin) expect(its.reduce((sum, s) => sum + s.duration / 60, 0)).toBeLessThanOrEqual(task.timeEstimateMin)
      if (task.completedAt) expect(its.every((s) => (s.endTime as Date) <= (task.completedAt as Date))).toBe(true)
    }
    expect(sessions.filter((s) => s.taskId).length).toBeGreaterThan(sessions.length / 2)
  }
  const { sample, began } = await startedAt(new Date("2027-01-04T15:00:00Z"), 0)
  const today = sample.sessions.filter((s) => (s.startTime as Date) >= began)
  const titles = today.map((s) => sample.tasks.find((t) => t.id === s.taskId)?.title)
  expect(titles.sort()).toEqual(["Fix the contact form", "Fix the contact form", "Write the case study", "Write the case study"])
})

it("refers only to what is in it, and has each day of a habit once", async () => {
  const { sample } = await startedAt(...MOMENTS[20])
  const ids = (rows: { id?: string }[]) => new Set(rows.map((row) => row.id))
  const [lists, goals, rules, tasks, tags, habits] = [sample.lists, sample.goals, sample.rules, sample.tasks, sample.tags, sample.habits].map(ids)
  const among = (there: Set<unknown>, those: unknown[]) => those.filter((one) => one != null && !there.has(one))

  expect(among(lists, sample.tasks.map((t) => t.listId))).toEqual([])
  expect(among(goals, sample.tasks.map((t) => t.goalId))).toEqual([])
  expect(among(rules, sample.tasks.map((t) => t.recurrenceId))).toEqual([])
  expect(among(tasks, [...sample.tasks.map((t) => t.parentTaskId), ...sample.reminders.map((r) => r.taskId), ...sample.sessions.map((s) => s.taskId)])).toEqual([])
  expect(among(tasks, sample.taskTags.map((x) => x.taskId)).concat(among(tags, sample.taskTags.map((x) => x.tagId)))).toEqual([])
  expect(among(habits, sample.checkIns.map((c) => c.habitId))).toEqual([])
  expect(tags.size + tasks.size).toBe(7 + 47) // and no two with the same id
  expect(new Set(sample.checkIns.map((c) => `${c.habitId} ${(c.date as Date).getTime()}`)).size).toBe(sample.checkIns.length)
  // A view goes by the id of a tag, as the filter on the Tasks page does.
  expect(sample.views.some((v) => tags.has(new URLSearchParams(v.query).get("tags") ?? ""))).toBe(true)

  const all = [sample.lists, sample.tags, sample.goals, sample.rules, sample.tasks, sample.habits, sample.sessions, sample.views, sample.reminders]
  expect(all.flat().every((row) => row.userId === "u1")).toBe(true)
})

it("says all of it in either language, and no month or feast that has passed", async () => {
  const words = ({ lists, tags, goals, habits, tasks, views }: Sample) => [
    ...lists.map((l) => l.name), ...tags.map((t) => t.name), ...goals.map((g) => g.title),
    ...habits.map((h) => h.name), ...tasks.flatMap((t) => [t.title, t.description ?? "-"]), ...views.map((v) => v.name),
  ]
  const [english, indonesian] = [words((await startedAt(...MOMENTS[20], "en")).sample), words((await startedAt(...MOMENTS[20], "id")).sample)]
  expect(indonesian).toHaveLength(english.length)
  expect(english.filter((text, i) => text !== "-" && text === indonesian[i])).toEqual([])
  expect([...english, ...indonesian].join("\n")).not.toMatch(
    /\b(january|february|march|april|june|july|august|september|october|november|december|januari|februari|maret|mei|juni|juli|agustus|oktober|desember|christmas|new year|natal|lebaran|tahun baru)\b/i,
  )
})
