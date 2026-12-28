import { test, expect } from "@playwright/test"
import { closeDb, readReminders, readSeries, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * The task forms, where what matters is out of a unit test's reach: a browser in
 * one time zone talking to a server in another, and whether a dialog fits a
 * real screen.
 */

test.afterAll(async () => {
  await closeDb()
})

test.describe("reminders, for someone in Jakarta (UTC+7)", () => {
  // Tall, so that what fits on a laptop is the other describe's business.
  test.use({ timezoneId: "Asia/Jakarta", viewport: { width: 1280, height: 1200 } })

  test("saving a task without touching it leaves its reminder where it was", async ({ page }) => {
    await seed([{ title: "ALPHA", order: 10, reminder: "2026-12-30 02:00" }]) // 09:00 in Jakarta
    await signIn(page)
    await page.goto("/tasks")

    for (let save = 1; save <= 2; save++) {
      await page.getByRole("button", { name: "Edit", exact: true }).click()
      await page.getByRole("button", { name: "Save Changes", exact: true }).click()
      await expect(page.getByRole("heading", { name: "Edit Task" })).toBeHidden()
      expect(await readReminders(), `after save ${save}`).toEqual(["2026-12-30 02:00"])
    }
  })

  test("a time left in the input is saved, and means what it said", async ({ page }) => {
    await seed([])
    await signIn(page)
    await page.goto("/tasks")

    await page.getByRole("button", { name: "+ New Task" }).click()
    await page.getByLabel("Title *").fill("Call the bank")
    await page.getByLabel("Reminder time").fill("2026-12-30T09:00")
    await page.getByRole("button", { name: "Create Task" }).click()
    await expect(page.getByRole("heading", { name: "Create New Task" })).toBeHidden()

    expect(await readReminders()).toEqual(["2026-12-30 02:00"])
  })
})

test.describe("on a 1366x768 laptop", () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test("why a task was not saved can be seen from the button", async ({ page }) => {
    await seed([{ title: "ALPHA", order: 10 }])
    await signIn(page)
    await page.goto("/tasks")
    const why = page.getByText("A tag can have at most 50 characters.")

    // The button is at the bottom of the form, and what it had to say was at the top.
    await page.getByRole("button", { name: "+ New Task" }).click()
    await page.getByLabel("Title *").fill("BRAVO")
    await page.getByLabel(/^Tags/).fill("x".repeat(51))
    await page.getByRole("button", { name: "Create Task" }).click()
    await expect(why).toBeInViewport({ ratio: 1 })

    await page.goto("/tasks")
    await page.getByRole("button", { name: "Edit", exact: true }).click()
    await page.getByLabel(/^Tags/).fill("x".repeat(51))
    await page.getByRole("button", { name: "Save Changes", exact: true }).click()
    await expect(why).toBeInViewport({ ratio: 1 })
  })

  test("the whole New Task form can be reached", async ({ page }) => {
    await seed([])
    await signIn(page)
    await page.goto("/tasks")
    await page.getByRole("button", { name: "+ New Task" }).click()

    // Its title was above the top edge and its buttons below the bottom one,
    // with nothing to scroll.
    await expect(page.getByRole("heading", { name: "Create New Task" })).toBeInViewport({ ratio: 1 })
    const create = page.getByRole("button", { name: "Create Task" })
    await create.scrollIntoViewIfNeeded()
    await expect(create).toBeInViewport({ ratio: 1 })
  })
})

test.describe("a due date, for someone in New York (UTC-5)", () => {
  test.use({ timezoneId: "America/New_York" })

  test("is the same day wherever it is shown, and after a save", async ({ page }) => {
    await seed([
      { title: "ALPHA", order: 10, due: "2026-12-30", repeats: "daily" },
      { title: "BETA", order: 20, due: "2026-12-30", goal: "Move house" },
    ])
    await signIn(page)
    await page.goto("/tasks")

    await expect(page.getByText("Due: Dec 30")).toHaveCount(2)
    await page.getByRole("button", { name: "Edit", exact: true }).first().click()
    await expect(page.getByLabel("Due Date")).toHaveValue("2026-12-30")
    await page.getByRole("button", { name: "Save Changes", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Edit Task" })).toBeHidden()
    expect(await readSeries("ALPHA")).toMatchObject({ due: "2026-12-30" })

    await page.goto("/goals")
    await page.getByRole("button", { name: "Move house", exact: true }).click()
    await expect(page.getByRole("dialog").getByText("2026-12-30")).toBeVisible()
  })
})
