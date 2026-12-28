import { test, expect } from "@playwright/test"
import { closeDb, E2E_EMAIL, E2E_PASSWORD, seed } from "./support/db"
import { signIn, signInAsPhone } from "./support/board"

/** Signing the others out, with two browsers and a phone that are really signed in. */

test.afterAll(async () => {
  await closeDb()
})

test("another password signs out every other device, and not this one", async ({ page, browser, request }) => {
  await seed([{ title: "ALPHA", order: 1 }])
  await signIn(page)
  const elsewhere = await browser.newContext()
  const other = await elsewhere.newPage()
  await signIn(other)
  const phone = await signInAsPhone(request)
  expect((await request.get("/api/v1/tasks", { headers: phone })).status()).toBe(200)
  await page.waitForTimeout(1100) // the token of a phone has whole seconds

  await page.goto("/settings")
  await page.getByLabel("Current password").fill(E2E_PASSWORD)
  await page.getByLabel("New password").fill("another-password-9")
  await page.getByRole("button", { name: "Change password" }).click()
  await expect(page.getByText("Your password is changed. Every other device is signed out.")).toBeVisible()

  await page.goto("/tasks")
  await expect(page.getByRole("button", { name: "ALPHA", exact: true })).toBeVisible()
  await other.goto("/tasks")
  await expect(other).toHaveURL(/signin/)
  expect((await request.get("/api/v1/tasks", { headers: phone })).status()).toBe(401)

  // The old password is of no use any more, and the new one is.
  await other.getByLabel("Email").fill(E2E_EMAIL)
  await other.getByLabel("Password").fill(E2E_PASSWORD)
  await other.getByRole("button", { name: "Sign In" }).click()
  await expect(other.getByText("Invalid email or password")).toBeVisible()
  await other.getByLabel("Password").fill("another-password-9")
  await other.getByRole("button", { name: "Sign In" }).click()
  await expect(other).toHaveURL(/today/)
  await page.reload()
  await expect(page.getByRole("button", { name: "ALPHA", exact: true })).toBeVisible()
  await elsewhere.close()
})

test("the name is greeted on the next page", async ({ page }) => {
  await seed([])
  await signIn(page)
  await page.goto("/settings")
  await page.getByLabel("Name", { exact: true }).fill("Somebody Else")
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible()
  await page.waitForTimeout(1200)
  await page.goto("/dashboard")
  await expect(page.getByText("Welcome back, Somebody Else!")).toBeVisible()
})
