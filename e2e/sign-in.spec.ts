import { test, expect } from "@playwright/test"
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
