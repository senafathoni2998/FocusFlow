import { test, expect } from "@playwright/test"
import { closeDb, readColumn, readSeries, seed } from "./support/db"
import { openSearch, signIn, signInAsPhone } from "./support/board"

/** Tasks with steps, from what the database keeps to what the page shows of it. */

test.use({ viewport: { width: 1280, height: 900 } })

test.afterAll(async () => {
  await closeDb()
})

test("a repeating task comes back on its new day, with its steps to do again", async ({ page, request }) => {
  await seed([
    { title: "RENT", order: 10, due: "2026-01-01", repeats: "monthly" },
    { title: "TRANSFER", order: 10, stepOf: "RENT", status: "completed" },
  ])
  // Moved on the phone, which sends no more than the date.
  const moved = await request.patch("/api/v1/tasks/e2e-rent", {
    headers: await signInAsPhone(request),
    data: { dueDate: "2026-01-15" },
  })
  expect(moved.ok()).toBe(true)

  await signIn(page)
  await page.goto("/tasks")
  await expect(page.getByTitle("Subtasks completed")).toHaveText("☑ 1/1")
  await page.locator("select", { has: page.locator("option[value=in-progress]") }).selectOption("completed")

  await expect(page.getByTitle("Subtasks completed")).toHaveText("☑ 0/1")
  expect(await readSeries("RENT")).toEqual({ status: "todo", due: "2026-02-15", done: 1 })
  expect((await readColumn("todo")).map(([title]) => title).sort()).toEqual(["RENT", "TRANSFER"])
})

test("a step found by searching leads to its task", async ({ page }) => {
  await seed([
    { title: "RENT", order: 10, due: "2026-01-01", status: "completed" },
    { title: "TRANSFER", order: 10, stepOf: "RENT" },
    { title: "ALPHA", order: 20, due: "2026-01-01" },
  ])
  await signIn(page)
  await openSearch(page)
  await page.keyboard.type("transf")
  await expect(page.getByRole("option", { name: /TRANSFER/ })).toContainText("Step of RENT")
  await page.keyboard.press("Enter")

  await expect(page).toHaveURL(/\/tasks\?view=list&q=RENT$/)
  await expect(page.getByRole("heading", { name: "RENT" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "ALPHA" })).toBeHidden()
  // Late, but done.
  await expect(page.getByRole("heading", { name: "Completed" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Overdue" })).toBeHidden()
})
