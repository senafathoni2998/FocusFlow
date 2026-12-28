import { test, expect } from "@playwright/test"
import { closeDb, everythingOf, seed } from "./support/db"
import { signInAsPhone } from "./support/board"

test.afterAll(async () => {
  await closeDb()
})

test("a deleted task comes back with all that it had", async ({ request }) => {
  await seed([
    { title: "Team meeting", order: 1, due: "2026-12-28", repeats: "weekly", reminder: "2026-12-28 09:00", tag: "work", list: "Work", goal: "Grow", estimateMin: 30, focused: true },
    { title: "Book the room", order: 2, stepOf: "Team meeting", status: "completed" },
    { title: "Send the agenda", order: 3, stepOf: "Team meeting", tag: "mail" },
  ])
  const headers = await signInAsPhone(request)
  const before = await everythingOf("Team meeting")
  expect(before).toHaveLength(3)

  const since = new Date().toISOString()
  const gone = await (await request.delete("/api/v1/tasks/e2e-team meeting", { headers })).json()
  expect(await everythingOf("Team meeting")).toEqual([])

  expect((await request.post(`/api/v1/trash/${gone.trashId}/restore`, { headers })).status()).toBe(200)
  expect(await everythingOf("Team meeting")).toEqual(before)

  // A phone that had heard of the one is to hear of the other.
  const sync = await (await request.get(`/api/v1/sync?since=${since}`, { headers })).json()
  expect(sync.changed.tasks).toHaveLength(3)
  expect(JSON.stringify(sync.deleted)).not.toContain("e2e-team meeting")
  expect((await request.post(`/api/v1/trash/${gone.trashId}/restore`, { headers })).status()).toBe(404)
})
