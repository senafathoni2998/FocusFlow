import { test, expect } from "./support/test"
import { closeDb, remindNow, seed } from "./support/db"
import { openSearch, signIn } from "./support/board"

test.afterAll(async () => {
  await closeDb()
})

test("reminders, search and chat are there from the moment of signing in", async ({ page }) => {
  await seed([{ title: "RENT", order: 10 }])
  await remindNow("RENT")
  await signIn(page)

  await expect(page.getByRole("alert").filter({ hasText: "RENT" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Open chat assistant" })).toBeVisible()
  await openSearch(page)
})

test("without an account there is no more than a little that the server reads", async ({ request }) => {
  const doors = ["/api/auth/callback/credentials", "/api/auth/signup", "/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/refresh"]
  for (const door of doors) {
    const headers = { "content-type": "application/json", "x-forwarded-for": door }
    expect((await request.post(door, { headers, data: `"${"x".repeat(20_000)}"` })).status(), door).toBe(413)
    expect((await request.post(door, { headers, data: `"${"x".repeat(2_000)}"` })).status(), door).not.toBe(413)
  }
})
