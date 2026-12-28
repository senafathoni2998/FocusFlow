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

test("on a slow connection, what is being saved is not saved twice, nor lost", async ({ page }) => {
  await seed([
    { title: "RENT", order: 10, due: "2026-01-01", repeats: "monthly" },
    { title: "TRANSFER", order: 10, stepOf: "RENT" },
  ])
  await signIn(page)
  await page.goto("/tasks")
  await page.route("**/tasks", async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 1000))
    await route.continue()
  })

  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await page.getByLabel("Complete subtask TRANSFER").click()
  await page.getByLabel("Add a subtask").fill("RECEIPT")
  await page.getByLabel("Add a subtask").press("Enter")
  await page.getByLabel("Add a subtask").fill("BUDGET")
  await page.getByRole("button", { name: "Save Changes" }).click()
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15000 })
  expect((await readColumn("todo")).map(([title]) => title).sort()).toEqual(["BUDGET", "RECEIPT", "RENT"])
  expect((await readColumn("completed")).map(([title]) => title)).toEqual(["TRANSFER"])

  // Finishing it twice would skip February.
  const status = page.locator("select", { has: page.locator("option[value=in-progress]") })
  await status.selectOption("completed")
  await expect(status).toBeDisabled()
  await expect(status).toHaveValue("completed")
  // Nor in another view, where the card is a new one.
  await page.getByRole("button", { name: "list", exact: true }).click()
  await expect(status).toHaveValue("todo")
  await status.selectOption("completed")
  await expect(page.getByText("Due: Feb 1")).toBeVisible({ timeout: 15000 })
  await page.waitForTimeout(1500) // time enough for a second one
  expect(await readSeries("RENT")).toEqual({ status: "todo", due: "2026-02-01", done: 1 })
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
