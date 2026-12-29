import { test, expect } from "@playwright/test"
import { closeDb, E2E_EMAIL, E2E_PASSWORD, readColumn, seed } from "./support/db"
import { openTask, signIn } from "./support/board"

/**
 * The connection goes while the page is open. What matters only shows in a real
 * browser: asking Next for fresh data then replaces the app with the browser's
 * own "no internet" page.
 */

test.afterAll(async () => {
  await closeDb()
})

test("an open task keeps what was typed, and saves it by itself once the connection is back", async ({ page, context }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await signIn(page)
  await page.goto("/tasks")
  const panel = await openTask(page, "ALPHA")

  await context.setOffline(true)
  await page.getByLabel("Title", { exact: true }).fill("BRAVO")
  await expect(panel.getByText(/couldn't reach the server/i)).toBeVisible()
  // It is not to be lost by closing it. That tries once more, before the connection is back.
  const again = page.waitForEvent("requestfailed")
  await page.keyboard.press("Escape")
  await again
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("BRAVO")

  await context.setOffline(false)
  await expect(panel.getByText("Saved", { exact: true })).toBeVisible()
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
  await page.getByRole("button", { name: "Finish ALPHA" }).click()
  await expect(page.getByRole("alert").filter({ hasText: /couldn't reach the server/i })).toBeVisible()
  await expect(page.getByRole("button", { name: "Finish ALPHA" })).toBeEnabled()
  await expect(page).toHaveURL(/tasks$/)
})

test("signing in says so too, and goes on once the connection is back", async ({ page, context }) => {
  await seed([])
  await page.goto("/auth/signin")
  await page.getByLabel("Email").fill(E2E_EMAIL)
  await page.getByLabel("Password").fill(E2E_PASSWORD)
  const button = page.getByRole("button", { name: "Sign In" })

  await context.setOffline(true)
  await button.click()
  await expect(page.getByText(/couldn't reach the server/i)).toBeVisible()

  await context.setOffline(false)
  await page.route("**/api/auth/session", (route) => route.abort()) // the last thing it asks for
  await button.click()
  await page.waitForURL("**/today")
})

test("a page from before an update of the server asks to be loaded anew", async ({ page }) => {
  await seed([], { habit: "Read" })
  let said = ""
  page.on("dialog", (d) => {
    said = d.message()
    void d.accept()
  })
  await signIn(page)
  await page.goto("/habits")
  // What that page would send: the name the action had in another build.
  await page.route("**/habits", (route) => {
    const headers = route.request().headers()
    const name = headers["next-action"]
    return route.continue(
      name ? { headers: { ...headers, "next-action": name.slice(0, 2) + "0".repeat(name.length - 2) } } : {},
    )
  })
  await page.getByRole("button", { name: "Mark done today" }).click()
  await expect.poll(() => said).toMatch(/updated.*reload the page/i)
  await expect(page.getByRole("button", { name: "Mark done today" })).toBeEnabled()
})
