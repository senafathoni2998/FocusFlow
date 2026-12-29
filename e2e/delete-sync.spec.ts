import { test, expect, type APIRequestContext, type Page } from "@playwright/test"
import { closeDb, seed } from "./support/db"
import { signIn, signInAsPhone } from "./support/board"

/**
 * Deleting in the browser, as a phone hears about it.
 *
 * The phone asks GET /api/v1/sync what changed since it last asked. These tests
 * press the real buttons and then ask the same question, because the browser and
 * the phone reach the database through different code: each half passed its own
 * tests while the two disagreed.
 */

test.afterAll(async () => {
  await closeDb()
})

interface Delta {
  changed: { tasks: { title: string; listId: string | null; goalId: string | null; tags: unknown[] }[] }
  deleted: { entityType: string; entityId: string }[]
}

async function browserAndPhone(page: Page, request: APIRequestContext) {
  await signIn(page)
  const headers = await signInAsPhone(request)
  const { serverTime } = await (await request.get("/api/v1/sync", { headers })).json()

  /** What the phone is told has changed since the test began. */
  const changes = async (): Promise<Delta> =>
    (await request.get("/api/v1/sync", { params: { since: serverTime }, headers })).json()

  /** Presses a delete button in the browser, until the phone is told what is gone. */
  const remove = async (button: string, gone: string, { first = "", asks = true } = {}) => {
    if (first) await page.getByRole("button", { name: first, exact: true }).click()
    if (asks) page.once("dialog", (d) => d.accept())
    await page.getByRole("button", { name: button, exact: true }).click()
    await expect
      .poll(async () => (await changes()).deleted.map((d) => `${d.entityType} ${d.entityId}`))
      .toContain(gone)
  }
  return { changes, remove }
}

test("the phone is told about everything deleted in the browser", async ({ page, request }) => {
  await seed([{ title: "ALPHA", order: 10, list: "Work", goal: "Run", tag: "errand" }], {
    habit: "Read",
    savedView: "Urgent",
  })
  const { remove } = await browserAndPhone(page, request)

  await page.goto("/tasks")
  await remove("Delete saved view Urgent", "savedFilter e2e-view")
  await page.getByRole("button", { name: "Filter" }).click()
  await remove("Delete tag", "tag e2e-tag-errand", { first: "Edit tag errand" })
  await remove("Delete list", "list e2e-list-work", { first: "Edit list Work" })
  await remove("Delete this task", "task e2e-alpha", { first: "ALPHA", asks: false })
  await page.goto("/goals")
  await remove("Delete", "goal e2e-goal-run")
  await page.goto("/habits")
  await remove("Delete", "habit e2e-habit-read")
})

test("and about the tasks left behind when their list, goal or tag is deleted", async ({ page, request }) => {
  // Otherwise they stay in a list the phone no longer shows, every edit from the
  // phone is refused over the missing list or goal, and the tag comes back.
  await seed([
    { title: "ALPHA", order: 10, list: "Work" },
    { title: "BRAVO", order: 20, goal: "Run" },
    { title: "CHARLIE", order: 30, tag: "errand" },
    { title: "DELTA", order: 40 },
  ])
  const { changes, remove } = await browserAndPhone(page, request)

  await page.goto("/tasks")
  await remove("Delete list", "list e2e-list-work", { first: "Edit list Work" })
  await page.getByRole("button", { name: "Filter" }).click()
  await remove("Delete tag", "tag e2e-tag-errand", { first: "Edit tag errand" })
  await page.goto("/goals")
  await remove("Delete", "goal e2e-goal-run")

  const { tasks } = (await changes()).changed
  expect(tasks.map((t) => `${t.title} list=${t.listId} goal=${t.goalId} tags=${t.tags.length}`).sort()).toEqual([
    "ALPHA list=null goal=null tags=0",
    "BRAVO list=null goal=null tags=0",
    "CHARLIE list=null goal=null tags=0",
    // Not DELTA: nothing happened to it.
  ])
})

test("a phone that deletes a tag itself can still save the tasks that had it", async ({ request }) => {
  // It does not reload them after that, so the version it sends is the old one.
  await seed([{ title: "ALPHA", order: 10, tag: "errand" }])
  const headers = await signInAsPhone(request)
  const { tasks } = await (await request.get("/api/v1/tasks", { headers })).json()

  await request.delete("/api/v1/tags/e2e-tag-errand", { headers })

  const saved = await request.patch(`/api/v1/tasks/${tasks[0].id}`, {
    headers,
    data: { title: "BRAVO", expectedUpdatedAt: tasks[0].updatedAt },
  })
  expect(saved.status(), await saved.text()).toBe(200)
})
