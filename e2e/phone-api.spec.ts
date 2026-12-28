import { test, expect } from "@playwright/test"
import { closeDb, readColumn, readReminders, readSeries, seed } from "./support/db"
import { signInAsPhone } from "./support/board"

/** What the phone asks for that a browser does through its own actions. */

test.afterAll(async () => {
  await closeDb()
})

test("a repeating task is finished on the phone and taken back", async ({ request }) => {
  await seed([
    { title: "Meeting", order: 1, due: "2026-12-28", repeats: "weekly", reminder: "2026-12-28 09:00" },
    { title: "Agenda", order: 2, stepOf: "Meeting", status: "completed" },
  ])
  const headers = await signInAsPhone(request)
  const done = await (await request.post("/api/v1/tasks/e2e-meeting/complete", { headers })).json()
  expect(done).toMatchObject({ recurred: true, task: { dueDate: "2027-01-04" } })

  const undo = () => request.post("/api/v1/tasks/e2e-meeting/complete/undo", { headers, data: done.before })
  expect(await (await undo()).json()).toMatchObject({ task: { dueDate: "2026-12-28", status: "todo" } })
  expect(await readSeries("Meeting")).toEqual({ status: "todo", due: "2026-12-28", done: 0 })
  expect(await readReminders()).toEqual(["2026-12-28 09:00"])
  expect((await readColumn("completed")).map(([title]) => title)).toEqual(["Agenda"])
  expect((await undo()).status()).toBe(409)
})

test("a task whose deletion was asked for twice can still be brought back", async ({ request }) => {
  await seed([
    { title: "Meeting", order: 1 },
    { title: "Agenda", order: 2, stepOf: "Meeting" },
  ])
  const headers = await signInAsPhone(request)
  const remove = (id = "e2e-meeting") => request.delete(`/api/v1/tasks/${id}`, { headers })
  // Twice at once, for the phone may ask again while the first is still at work.
  const [{ trashId }, other] = await Promise.all([remove(), remove()].map(async (res) => (await res).json()))
  expect(other).toEqual({ success: true, trashId })
  expect(await (await remove()).json()).toEqual({ success: true, trashId }) // the first answer got lost
  expect((await remove("e2e-agenda")).status()).toBe(404) // it went with its task, and comes back with it
  expect((await remove("nobody's")).status()).toBe(404)

  expect((await request.post(`/api/v1/trash/${trashId}/restore`, { headers })).status()).toBe(200)
  expect((await readColumn()).map(([title]) => title)).toEqual(["Meeting", "Agenda"])
})

test("one of a series is moved on the phone, and the series is not", async ({ request }) => {
  await seed([
    { title: "Meeting", order: 1, due: "2026-12-28", repeats: "weekly" },
    { title: "Call", order: 2, due: "2026-12-28" },
  ])
  const headers = await signInAsPhone(request)
  const move = (moves: object[]) => request.post("/api/v1/tasks/move", { headers, data: { moves } })
  const both = [{ id: "e2e-meeting", to: "2026-12-30" }, { id: "e2e-call", to: null }]
  for (let twice = 0; twice < 2; twice++) {
    const { tasks } = await (await move(both)).json()
    expect(Object.fromEntries(tasks.map((t: any) => [t.id, t.dueDate]))).toEqual({
      "e2e-meeting": "2026-12-30", "e2e-call": null,
    })
  }
  const done = await (await request.post("/api/v1/tasks/e2e-meeting/complete", { headers })).json()
  expect(done.task.dueDate).toBe("2027-01-04")

  expect((await move([{ id: "e2e-call", to: "2026-02-30" }])).status()).toBe(400)
  expect((await move([{ id: "somebody else's", to: "2026-12-30" }])).status()).toBe(404)
  expect((await request.post("/api/v1/tasks/move", { headers, data: {} })).status()).toBe(400)
  expect((await request.post("/api/v1/tasks/move", { data: { moves: both } })).status()).toBe(401)
})
