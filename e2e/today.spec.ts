import { test, expect } from "@playwright/test"
import { closeDb, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * "Today", for somebody on another day than the server, which runs in UTC. This
 * browser always is: behind it in its morning, ahead of it from ten o'clock on.
 */
test.use({ timezoneId: new Date().getUTCHours() < 10 ? "Pacific/Pago_Pago" : "Pacific/Kiritimati" })

test.afterAll(async () => {
  await closeDb()
})

test("what is done today counts as today", async ({ page }) => {
  await seed([], { habit: "Read" })
  await page.clock.install()
  await signIn(page)
  await page.goto("/habits")
  await page.getByRole("button", { name: "Mark done today" }).click()
  await expect(page.getByRole("button", { name: "Undo today" })).toBeEnabled()

  await page.goto("/timer")
  await page.getByRole("button", { name: "Start" }).click()
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible()
  await page.clock.fastForward("25:00")
  await expect(page.getByRole("alert").filter({ hasText: "Focus time is over" })).toBeVisible()
  const today = await page.evaluate(() => new Date().toLocaleDateString("en-CA"))
  const { dailyData } = await (await page.request.get("/api/analytics")).json()
  expect(dailyData.at(-1)).toMatchObject({ date: today, sessions: 1 })

  await page.goto("/dashboard")
  await expect(page.getByText("Great job staying consistent!")).toBeVisible()
  await expect(page.getByText("need a check-in today")).toBeHidden()
})

test("a page that is left open goes on to the next day", async ({ page }) => {
  await page.clock.install()
  await page.goto("/auth/signin")
  const tomorrow = await page.evaluate(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toLocaleDateString("en-CA")
  })
  await seed([{ title: "Water the plants", order: 1, due: tomorrow }])
  await signIn(page)

  await page.goto("/tasks?horizon=today")
  await expect(page.getByText("Water the plants")).toBeHidden()
  await page.clock.fastForward("24:00:00")
  await expect(page.getByText("Water the plants")).toBeVisible()
})
