import { test, expect } from "@playwright/test"
import { closeDb, readColumn, seed, withoutTasks } from "./support/db"
import { openTask, signIn } from "./support/board"

/** When there is nothing to show, and what comes back from it. */

test.afterAll(async () => {
  await closeDb()
})

test("a page that fails says so, with the menu still there, and can be tried again", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 1 }])
  await signIn(page)
  await withoutTasks(async () => {
    await page.goto("/upcoming")
    await expect(page.getByRole("heading", { name: "This page didn't load" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Habits" })).toBeVisible()
  })
  await page.reload()
  await expect(page.getByRole("heading", { name: "Upcoming" })).toBeVisible()
})

test("an address that is none leads back", async ({ page }) => {
  await seed([])
  await signIn(page)
  expect((await page.goto("/nonsense"))!.status()).toBe(404)
  await expect(page.getByRole("heading", { name: "There is no such page" })).toBeVisible()
  await page.getByRole("link", { name: "Go to Today" }).click()
  await expect(page).toHaveURL(/today$/)
})

test("a deleted task can be brought back when the note is long gone", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 1 }, { title: "STEP", order: 2, stepOf: "ALPHA" }])
  await signIn(page)
  await page.goto("/tasks")
  const panel = await openTask(page, "ALPHA")
  await panel.getByRole("button", { name: "Delete this task" }).click()
  await expect(panel).toBeHidden()
  await page.goto("/settings")
  await expect(page.getByText(/, with 1 step$/)).toBeVisible()
  await page.getByRole("button", { name: "Bring back ALPHA" }).click()
  await expect(page.getByText("Nothing was deleted in the last 30 days.")).toBeVisible()
  expect((await readColumn()).map(([title]) => title)).toEqual(["ALPHA", "STEP"])
})
