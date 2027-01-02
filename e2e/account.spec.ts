import { execFile } from "child_process"
import { promisify } from "util"
import { test, expect, whole, type Page } from "./support/test"
import { closeDb, E2E_DATABASE_URL, E2E_EMAIL, E2E_PASSWORD, seed } from "./support/db"
import { signIn, signInAsPhone } from "./support/board"

/** Signing the others out, with two browsers and a phone that are really signed in. */

/**
 * With nothing under way any more. Every answer brings the cookie along that its request
 * came with, and one from before would take the new one away: this browser has to sign in
 * again then. Nobody types a password that fast.
 */
const openSettings = (page: Page) => page.goto("/settings", { waitUntil: "networkidle" })

test.afterAll(async () => {
  await closeDb()
})

test("another password signs out every other device, and not this one", async ({ page, browser, request }) => {
  await seed([{ title: "ALPHA", order: 1 }])
  await signIn(page)
  const elsewhere = await browser.newContext()
  const other = whole(await elsewhere.newPage())
  await signIn(other)
  const phone = await signInAsPhone(request)
  expect((await request.get("/api/v1/tasks", { headers: phone })).status()).toBe(200)
  await page.waitForTimeout(1100) // the token of a phone has whole seconds

  await openSettings(page)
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

test("a copy of this browser's own cookie is over as well", async ({ page, context, browser }) => {
  await seed([{ title: "ALPHA", order: 1 }])
  await signIn(page)
  const copied = await browser.newContext({ storageState: await context.storageState() })
  const thief = whole(await copied.newPage())
  await thief.goto("/tasks")
  await expect(thief.getByRole("button", { name: "ALPHA", exact: true })).toBeVisible()

  await openSettings(page)
  await page.getByRole("button", { name: "Make a link" }).click()
  await expect(page.getByRole("textbox", { name: "Calendar link" })).toBeVisible()
  await page.getByLabel("Current password").fill(E2E_PASSWORD)
  await page.getByRole("button", { name: "Only sign out other devices" }).click()
  await expect(page.getByText("Every other device is signed out.", { exact: true })).toBeVisible()
  // The page is drawn again with the new cookie, and stays where it is.
  await expect(page.getByRole("button", { name: "Make a link" })).toBeVisible()
  await expect(page.getByText("Every other device is signed out.", { exact: true })).toBeVisible()

  // Nor is it let in by asking for a new one itself.
  const { csrfToken } = await (await copied.request.get("/api/auth/csrf")).json()
  await copied.request.post("/api/auth/session", { data: { csrfToken, data: { renewed: "x", signedInAt: Date.now() } } })
  await thief.goto("/tasks")
  await expect(thief).toHaveURL(/signin/)

  await page.goto("/tasks")
  await expect(page.getByRole("button", { name: "ALPHA", exact: true })).toBeVisible()
  await copied.close()
})

test("whoever runs the server replaces a forgotten password, and all that got in with the old one is out", async ({ page, request }) => {
  const replace = (email: string) =>
    promisify(execFile)("node", ["scripts/new-password.mjs", email], { env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL } })
  await seed([])
  await signIn(page)
  const phone = await signInAsPhone(request)
  await openSettings(page)
  await page.getByRole("button", { name: "Make a link" }).click()
  const calendar = await page.getByRole("textbox", { name: "Calendar link" }).inputValue()
  expect((await request.get(calendar)).status()).toBe(200)
  await page.waitForTimeout(1100) // the token of a phone has whole seconds

  // The address may be forgotten as well. One that is only alike is somebody else's.
  for (const other of ["somebody@example.com", E2E_EMAIL.replace("e2e", "e_e")])
    await expect(replace(other)).rejects.toMatchObject({ stdout: "", stderr: expect.stringContaining(E2E_EMAIL) })
  await page.goto("/tasks")
  await expect(page).toHaveURL(/tasks/)

  const { stdout } = await replace("E2E@FocusFlow.test")
  const [, password] = /^New password for e2e@focusflow\.test: (\S{19})$/m.exec(stdout)!
  await page.goto("/tasks")
  await expect(page).toHaveURL(/signin/)
  expect((await request.get("/api/v1/tasks", { headers: phone })).status()).toBe(401)
  expect((await request.get(calendar)).status()).toBe(404)

  await page.getByLabel("Email").fill(E2E_EMAIL)
  await page.getByLabel("Password").fill(E2E_PASSWORD)
  await page.getByRole("button", { name: "Sign In" }).click()
  await expect(page.getByText("Invalid email or password")).toBeVisible()
  await page.getByLabel("Password").fill(password)
  await page.getByRole("button", { name: "Sign In" }).click()
  await expect(page).toHaveURL(/today/)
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
