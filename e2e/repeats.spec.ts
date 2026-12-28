import { test, expect } from "@playwright/test"
import { closeDb, readSeries, seed } from "./support/db"
import { openTask, signIn } from "./support/board"

/** How a task repeats, from the form to the database and back, west of the server. */

test.use({ timezoneId: "America/New_York", viewport: { width: 1280, height: 900 } })

test.afterAll(async () => {
  await closeDb()
})

test("every other week on two days, until a date", async ({ page }) => {
  await seed([{ title: "BINS", order: 1, due: "2026-12-28" }]) // a Monday
  await signIn(page)
  await page.goto("/tasks")
  const panel = await openTask(page, "BINS")
  await panel.getByLabel("Repeat").selectOption("weekly")
  await panel.getByLabel("Every how many").fill("2")
  await panel.getByRole("button", { name: "Tuesday" }).click()
  await panel.getByRole("button", { name: "Thursday" }).click()
  await panel.getByRole("button", { name: "Monday" }).click()
  await expect(panel.getByLabel("Due", { exact: true })).toHaveValue("2026-12-29")
  await panel.getByLabel("Ends").selectOption("until")
  await panel.getByLabel("Last day").fill("2027-01-12")
  await expect(panel.getByText("Saved", { exact: true })).toBeVisible()
  await expect(page.getByText("Every 2 weeks: Tue, Thu")).toBeVisible()

  await page.reload()
  await expect(panel.getByLabel("Every how many")).toHaveValue("2")
  await expect(panel.getByLabel("Last day")).toHaveValue("2027-01-12")
  await expect(panel.getByRole("button", { name: "Thursday" })).toHaveAttribute("aria-pressed", "true")
  await panel.getByRole("button", { name: "Close" }).click()
  await expect(panel).toBeHidden()

  for (const [due, shown] of [["2026-12-31", "Thu, Dec 31"], ["2027-01-12", "Tue, Jan 12"]]) {
    await page.getByRole("button", { name: "Finish BINS" }).click()
    await expect.poll(() => readSeries("BINS")).toMatchObject({ status: "todo", due })
    // Until its card has the new day, a click is one too many for the old one, and is refused.
    await expect(page.getByRole("main").getByText(shown, { exact: true })).toBeVisible()
  }
  await page.getByRole("button", { name: "Finish BINS" }).click() // that was the last one
  await expect.poll(() => readSeries("BINS")).toMatchObject({ status: "completed" })
})

test("from one line, and a start that is still to come", async ({ page }) => {
  await seed([])
  await signIn(page)
  await page.goto("/tasks")
  await page.getByLabel("Quick add a task").fill("Water the cactus every 3 days")
  await page.keyboard.press("Enter")
  await expect(page.getByText("Every 3 days")).toBeVisible()

  const panel = await openTask(page, "Water the cactus")
  const start = new Date(Date.now() + 3 * 86400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" })
  await panel.getByLabel("Due", { exact: true }).fill(start)
  await panel.getByLabel("Not before").fill(start)
  await expect(panel.getByText("Saved", { exact: true })).toBeVisible()
  await panel.getByRole("button", { name: "Close" }).click()
  await expect(page.getByRole("button", { name: "Water the cactus", exact: true })).toBeHidden()
  await page.getByRole("button", { name: "Show 1 that can't start yet" }).click()
  await expect(page.getByRole("button", { name: "Water the cactus", exact: true })).toBeVisible()
  await expect(page.getByText(/^not before /)).toBeVisible()
})
