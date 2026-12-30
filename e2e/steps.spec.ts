import { test, expect } from "./support/test"
import { closeDb, readColumn, readSeries, seed } from "./support/db"
import { openSearch, openTask, signIn, signInAsPhone } from "./support/board"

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
  await expect(page.getByText("1/1 steps")).toBeVisible()
  await page.getByRole("button", { name: "Finish RENT" }).click()

  await expect(page.getByText("0/1 steps")).toBeVisible()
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
  let saved: Promise<unknown> | undefined
  await page.route(/\/tasks(\?|$)/, async (route) => {
    if (route.request().method() === "POST") await (saved ?? new Promise((r) => setTimeout(r, 1000)))
    await route.continue()
  })

  await openTask(page, "RENT")
  await page.getByRole("checkbox", { name: "TRANSFER" }).click()
  await page.getByLabel("Add a step").fill("RECEIPT")
  await page.getByLabel("Add a step").press("Enter")
  await page.getByLabel("Add a step").fill("BUDGET")
  await page.getByRole("button", { name: "Close" }).click()
  await expect(page.getByRole("complementary", { name: "Task details" })).toBeHidden({ timeout: 15000 })
  expect((await readColumn("todo")).map(([title]) => title).sort()).toEqual(["BUDGET", "RECEIPT", "RENT"])
  expect((await readColumn("completed")).map(([title]) => title)).toEqual(["TRANSFER"])

  // Finishing it twice would skip February. It is being saved until it was tried again.
  let done = () => {}
  saved = new Promise<void>((r) => (done = r))
  await page.getByRole("button", { name: "Finish RENT" }).click()
  await expect(page.getByRole("button", { name: "Reopen RENT" })).toBeDisabled()
  // Nor in another view, where the card is a new one.
  await page.getByRole("button", { name: "list", exact: true }).click()
  await page.getByRole("button", { name: "Finish RENT" }).click()
  done()
  await expect(page.getByText("Sun, Feb 1", { exact: true })).toBeVisible({ timeout: 15000 })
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

  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("RENT")
  await expect(page.locator("li[aria-current=true]")).toContainText("TRANSFER")
  await expect(page).toHaveURL(/\/today\?task=e2e-transfer$/) // still where the user was
})
