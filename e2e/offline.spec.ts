import { test, expect } from "@playwright/test"
import { closeDb, readColumn, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * The connection goes while the page is open. What matters only shows in a real
 * browser: asking Next for fresh data then replaces the app with the browser's
 * own "no internet" page.
 */

test.afterAll(async () => {
  await closeDb()
})

test("a form keeps what was typed, and saves it once the connection is back", async ({ page, context }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await signIn(page)
  await page.goto("/tasks")
  await page.getByRole("button", { name: "Edit", exact: true }).click()
  await page.getByLabel("Title *").fill("BRAVO")
  const save = page.getByRole("button", { name: "Save Changes", exact: true })

  await context.setOffline(true)
  await save.click()
  await expect(page.getByText(/couldn't reach the server/i)).toBeVisible()
  await expect(page.getByLabel("Title *")).toHaveValue("BRAVO")

  await context.setOffline(false)
  await save.click()
  await expect(page.getByRole("dialog")).toBeHidden()
  expect(await readColumn()).toEqual([["BRAVO", 10]])
})

test("what could not be sent is changed back, and the page stays", async ({ page, context }) => {
  await seed([{ title: "ALPHA", order: 10 }], { habit: "Read" })
  const said: string[] = []
  page.on("dialog", (d) => {
    said.push(d.message())
    void d.accept()
  })
  await signIn(page)

  await page.goto("/habits")
  await context.setOffline(true)
  await page.getByRole("button", { name: "Mark done today" }).click()
  await expect.poll(() => said.length).toBe(1)
  await expect(page.getByRole("button", { name: "Mark done today" })).toBeEnabled()
  await page.getByRole("button", { name: "Delete" }).first().click()
  await expect.poll(() => said.length).toBe(3) // the question, then the answer
  await expect(page.getByText("Read", { exact: true })).toBeVisible()

  await context.setOffline(false)
  await page.goto("/tasks")
  await context.setOffline(true)
  const status = page.locator("select", { has: page.locator("option[value=in-progress]") }).first()
  await status.selectOption("in-progress")
  await expect.poll(() => said.length).toBe(4)
  await expect(status).toHaveValue("todo")
  await expect(page).toHaveURL(/tasks$/)
})
