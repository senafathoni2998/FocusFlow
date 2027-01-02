import { test, expect } from "./support/test"
import { closeDb, putUnder, readColumn, readReminders, readSeries, seed, untouched } from "./support/db"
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

test("a phone hears of what is no change to the task itself", async ({ request }) => {
  await seed(
    ["Put off", "Reminded", "Not reminded", "Labelled", "Repeated", "Left alone"].map((title, i) => ({
      title, order: i, due: "2026-12-28", repeats: "weekly" as const, reminder: "2026-12-28 09:00",
    })),
  )
  await untouched()
  const headers = await signInAsPhone(request)
  const sync = async (since = "") => (await request.get(`/api/v1/sync?since=${since}`, { headers })).json()
  const { changed, serverTime } = await sync()
  expect((await sync(serverTime)).changed.tasks).toEqual([])

  const its = (title: string) => changed.tasks.find((task: any) => task.title === title)
  const patch = (title: string, data: object) => request.patch(`/api/v1/tasks/${its(title).id}`, { headers, data })
  const at = new Date(Date.now() + 86_400_000).toISOString()
  const [reminder] = its("Put off").reminders
  await request.post("/api/v1/reminders/snooze", { headers, data: { id: reminder.id, at } })
  await patch("Reminded", { reminders: [reminder.triggerAt, at] })
  await patch("Not reminded", { reminders: [] })
  await patch("Labelled", { tags: ["home"] })
  await patch("Repeated", { recurrence: "daily" })

  const now = Object.fromEntries((await sync(serverTime)).changed.tasks.map((task: any) => [task.title, task]))
  expect(Object.keys(now).sort()).toEqual(["Labelled", "Not reminded", "Put off", "Reminded", "Repeated"])
  expect(now["Put off"].reminders).toEqual([{ id: reminder.id, triggerAt: at, snoozedFrom: reminder.triggerAt }])
  expect(now["Reminded"].reminders).toHaveLength(2)
  expect(now["Not reminded"].reminders).toEqual([])
  expect(now["Labelled"].tags.map((tag: any) => tag.name)).toEqual(["home"])
  expect(now["Repeated"].recurrence.freq).toBe("daily")
})

test("devices that use the same new labels at the same time all get them", async ({ request }) => {
  await seed([{ title: "Meeting", order: 1 }])
  const headers = await signInAsPhone(request)
  const sync = async (since = "") => (await request.get(`/api/v1/sync?since=${since}`, { headers })).json()
  const { serverTime } = await sync()
  // In another order on every other one: then two of them could each hold what the other waits for.
  const labels = (i: number) => (i % 2 ? ["home", "garden"] : ["garden", "home"])
  const answers = await Promise.all([
    ...[0, 1, 2, 3].map((i) => request.post("/api/v1/tasks", { headers, data: { title: `Task ${i}`, tags: labels(i) } })),
    request.patch("/api/v1/tasks/e2e-meeting", { headers, data: { tags: labels(1) } }),
  ])
  expect(answers.map((answer) => answer.status())).toEqual([201, 201, 201, 201, 200])

  const { changed } = await sync(serverTime)
  expect(changed.tags.map((tag: any) => tag.name).sort()).toEqual(["garden", "home"]) // one of each
  const ids = changed.tags.map((tag: any) => tag.id).sort()
  expect(changed.tasks).toHaveLength(5)
  for (const task of changed.tasks) expect(task.tags.map((tag: any) => tag.id).sort()).toEqual(ids)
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

test("a task can't be put under what is under it, and one that is can be deleted", async ({ request }) => {
  await seed([
    { title: "TRIP", order: 1 },
    { title: "PACK", order: 2, stepOf: "TRIP" },
    { title: "SHOES", order: 3, stepOf: "PACK" },
    { title: "HOUSE", order: 4 },
  ])
  const headers = await signInAsPhone(request)
  const put = async (id: string, parentTaskId: string) => (await request.patch(`/api/v1/tasks/${id}`, { headers, data: { parentTaskId } })).status()
  expect(await put("e2e-trip", "e2e-pack")).toBe(400)
  expect(await put("e2e-trip", "e2e-shoes")).toBe(400)
  expect(await put("e2e-shoes", "e2e-trip")).toBe(200)
  expect(await put("e2e-trip", "e2e-house")).toBe(200)

  // Looking for all that is under it went round in a circle until the memory was full.
  await putUnder("e2e-trip", "e2e-pack")
  const deleted = await request.delete("/api/v1/tasks/e2e-trip", { headers, timeout: 5_000 })
  expect(deleted.status()).toBe(200)
  expect((await readColumn()).map(([title]) => title)).toEqual(["HOUSE"])
  expect((await request.post(`/api/v1/trash/${(await deleted.json()).trashId}/restore`, { headers })).status()).toBe(200)
  const { tasks } = await (await request.get("/api/v1/tasks", { headers })).json()
  const parents = Object.fromEntries(tasks.map((task: any) => [task.title, task.parentTaskId]))
  expect(parents).toEqual({ HOUSE: null, TRIP: null, PACK: "e2e-trip", SHOES: "e2e-trip" })
})
