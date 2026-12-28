import { test, expect, type Page } from "@playwright/test"
import { closeDb, readDue, seed } from "./support/db"
import { openTask, signIn } from "./support/board"

/** The week as time, where it takes real layout and a real pointer. */

test.afterAll(async () => {
  await closeDb()
})

const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d
}
const day = (n: number) => inDays(n).toLocaleDateString("en-CA")
const place = (page: Page, n: number) =>
  page.locator("section", { has: page.locator(`#day-${day(n)}`) })

async function drag(page: Page, title: string, to: ReturnType<Page["locator"]>) {
  const from = (await page.getByRole("listitem").filter({ hasText: title }).boundingBox())!
  const over = (await to.boundingBox())!
  await page.mouse.move(from.x + 20, from.y + from.height - 6)
  await page.mouse.down()
  await page.mouse.move(over.x + over.width / 2, over.y + 60, { steps: 12 })
  await page.mouse.up()
}

test("a task is dragged to another day, to none, and back", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await seed([{ title: "ALPHA", order: 1, due: day(1), estimateMin: 60 }])
  await signIn(page)
  await page.goto("/upcoming")
  await expect(place(page, 1)).toContainText("1h of 4h")

  await drag(page, "ALPHA", place(page, 3))
  await expect(place(page, 3)).toContainText("ALPHA")
  await expect(place(page, 3)).toContainText("1h of 4h")
  await expect(page).toHaveURL(/upcoming$/) // it was not opened by that
  await page.reload()
  await expect(place(page, 3)).toContainText("ALPHA")

  await drag(page, "ALPHA", page.getByRole("region", { name: /^Without a day/ }))
  await expect(page.getByRole("region", { name: "Without a day 1" })).toContainText("ALPHA")
  await page.waitForTimeout(100) // dnd-kit swallows a click for 50 ms after a drag, sooner than a hand can press
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(place(page, 3)).toContainText("ALPHA")
})

test("a week that does not fit is arranged, and that can be taken back", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await seed([
    { title: "ALPHA", order: 1, due: day(1), estimateMin: 180 },
    { title: "BRAVO", order: 2, due: day(1), estimateMin: 120 },
    { title: "DAILY", order: 3, due: day(1), estimateMin: 60, repeats: "daily" },
    { title: "IDEA", order: 4, estimateMin: 30 },
  ])
  await signIn(page)
  await page.goto("/upcoming")
  await expect(place(page, 1)).toContainText("2h too much")
  await expect(place(page, 2)).toContainText("1h of 4h") // the daily one again

  await page.getByRole("button", { name: "Arrange", exact: true }).click()
  await expect(place(page, 2)).toContainText("ALPHA")
  await expect(place(page, 2)).toContainText("4h of 4h")
  await expect(page.getByRole("region", { name: "Without a day 0" })).toBeVisible()
  await expect.poll(() => readDue("ALPHA")).toBe(day(2)) // it is shown before it is saved
  await page.reload()
  await expect(place(page, 1)).toContainText("BRAVO")
  await expect(place(page, 1)).not.toContainText("ALPHA")
})

test("the hours of a day are kept", async ({ page }) => {
  await seed([])
  await signIn(page)
  await page.goto("/upcoming")
  await page.getByRole("button", { name: "Hours a day" }).click()
  const name = inDays(1).toLocaleDateString("en-US", { weekday: "long" })
  await page.getByLabel(name).fill("0")
  await expect(place(page, 1)).toContainText("Day off")
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await page.reload()
  await expect(place(page, 1)).toContainText("Day off")
})

for (const width of [360, 768, 1024, 1366]) {
  test(`all of it is on the page at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await seed([
      { title: "A title with a verylongwordthatdoesnotfitanywhereonthescreenofaphone in it", order: 1, due: day(0), estimateMin: 600 },
      { title: "BRAVO", order: 2, estimateMin: 30 },
    ])
    await signIn(page)
    await page.goto("/upcoming")
    const beyond = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(await beyond()).toBe(0)

    // Today is at the left edge: its menu opens the other way.
    await page.getByRole("button", { name: /^Move A title/ }).click()
    const menu = (await page.getByRole("menu").boundingBox())!
    expect(menu.x).toBeGreaterThanOrEqual(0)
    expect(menu.x + menu.width).toBeLessThanOrEqual(width)
    await page.keyboard.press("Escape")

    // The menu is beside the page, with all there is in it on one line each.
    if (width >= 1024) {
      const items = page.getByRole("navigation", { name: "Pages" }).locator("a, button")
      for (const { width: wide, height } of await items.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON()))) {
        expect(wide).toBeLessThanOrEqual(88)
        expect(height).toBeLessThan(60)
      }
      const panel = await openTask(page, "BRAVO")
      const today = (await place(page, 0).boundingBox())!
      expect(today.x + today.width).toBeLessThanOrEqual((await panel.boundingBox())!.x)
    }
  })
}
