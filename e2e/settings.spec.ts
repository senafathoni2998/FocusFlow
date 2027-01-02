import { test, expect, type Page } from "./support/test"
import { closeDb, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * A form that saves by itself waits for a moment. What is changed right before leaving is sent
 * when the next page is there already, which has no part in it: Next.js then looks for one
 * that has.
 */
test.afterAll(async () => {
  await closeDb()
})

/** To another page at once, and no further until the change that was sent is answered. */
const leave = async (page: Page) => {
  const saved = page.waitForResponse((answer) => {
    const sent = answer.request().postData()
    return !!sent && sent !== "[]" // that only asks, as a page does for reminders when it opens
  })
  await page.getByRole("link", { name: "Habits" }).click()
  await saved
}

test("what was changed right before leaving is kept", async ({ page }) => {
  await seed([])
  await signIn(page)

  await page.goto("/settings")
  await page.getByLabel("Focus", { exact: true }).fill("41")
  await leave(page)
  await page.goto("/settings")
  await page.getByLabel("Name", { exact: true }).fill("Alex")
  await leave(page)
  await page.goto("/timer")
  await page.getByRole("button", { name: "Lengths and goal" }).click()
  await page.getByLabel("Short break", { exact: true }).fill("7")
  await leave(page)
  await page.goto("/upcoming")
  await page.getByRole("button", { name: "Hours a day" }).click()
  await page.getByLabel("Monday").fill("5")
  await leave(page)

  await page.goto("/settings")
  await expect(page.getByLabel("Focus", { exact: true })).toHaveValue("41")
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Alex")
  await expect(page.getByLabel("Short break", { exact: true })).toHaveValue("7")
  await page.goto("/upcoming")
  await page.getByRole("button", { name: "Hours a day" }).click()
  await expect(page.getByLabel("Monday")).toHaveValue("5")
})
