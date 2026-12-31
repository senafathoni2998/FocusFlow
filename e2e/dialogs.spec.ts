import { test, expect } from "./support/test"
import { closeDb, readColumn, seed } from "./support/db"
import { openTask, signIn } from "./support/board"

/**
 * What is drawn in front of the page or beside it, with a real pointer, a real keyboard
 * and real layout.
 */

test.use({ viewport: { width: 1440, height: 900 } })

test.afterAll(async () => {
  await closeDb()
})

test("selecting text in an open task does not drag its card", async ({ page }) => {
  await seed([{ title: "ALPHA beta gamma delta", order: 10 }, { title: "BRAVO", order: 20 }])
  await signIn(page)
  await page.goto("/tasks")
  await openTask(page, "ALPHA beta gamma delta")

  const title = page.getByLabel("Title", { exact: true })
  const box = (await title.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 200, y)
  await page.mouse.down()
  await page.mouse.move(box.x + 14, y, { steps: 15 })
  await page.mouse.up()
  expect(await title.evaluate((i: HTMLInputElement) => i.selectionEnd! - i.selectionStart!)).toBeGreaterThan(5)
  expect(await readColumn()).toEqual([["ALPHA beta gamma delta", 10], ["BRAVO", 20]])
})

test("a form in front of the page, with the keyboard alone", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await signIn(page)
  await page.goto("/tasks")
  const dialog = page.getByRole("dialog", { name: "Create new task" })
  const opener = page.getByRole("button", { name: "+ New Task" })
  await opener.click()

  // Tab goes round in the dialog. The page behind it is out of reach.
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab")
    const outside = await page.evaluate(() => {
      const at = document.activeElement!
      return at !== document.body && !at.closest("[role=dialog]") ? at.outerHTML.slice(0, 80) : null
    })
    expect(outside, `after ${i + 1} Tabs`).toBeNull()
  }

  // Nothing was typed: Escape closes it, back to the button that opened it.
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()

  // Something was: it asks first.
  await page.keyboard.press("Enter")
  await page.getByLabel("Title *").fill("BRAVO")
  page.once("dialog", (question) => question.dismiss())
  await page.keyboard.press("Escape")
  await expect(page.getByLabel("Title *")).toHaveValue("BRAVO")
  page.once("dialog", (question) => question.accept())
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
})

test("the search does not come in front of a form, where a hit would throw it away", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await signIn(page)
  await page.goto("/tasks")
  const search = page.getByRole("dialog", { name: "Search" })
  await page.getByRole("button", { name: "+ New Task" }).click()
  await page.getByLabel("Title *").fill("BRAVO")

  await page.keyboard.press("Control+k")
  await page.keyboard.type("!")
  await expect(page.getByLabel("Title *")).toHaveValue("BRAVO!")
  await expect(search).toBeHidden()

  page.once("dialog", (question) => question.accept())
  await page.keyboard.press("Escape")
  await expect(page.getByLabel("Title *")).toBeHidden()
  await page.keyboard.press("Control+k")
  await expect(search).toBeVisible()
})

for (const width of [1024, 1440]) {
  test(`a card keeps what it says inside at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await seed([{
      title: "A title that is long enough to go on for more than one line of a card, and then some", order: 10,
      due: "2026-12-30", repeats: "weekly", reminder: "2026-12-30 02:00", estimateMin: 120, tag: "errand",
    }])
    await signIn(page)
    await page.goto("/tasks")
    const card = page.locator("div.bg-white", { has: page.getByRole("heading", { name: /^A title/ }) }).last()
    const edges = async (l: typeof card) => {
      const b = (await l.boundingBox())!
      return { left: b.x, right: b.x + b.width }
    }
    const inside = await edges(card)
    for (const part of [card.getByRole("heading"), card.getByText("Wed, Dec 30"), card.getByText("Weekly"), card.getByText("#errand")]) {
      const at = await edges(part)
      expect(at.left).toBeGreaterThanOrEqual(inside.left)
      expect(at.right).toBeLessThanOrEqual(inside.right)
    }
  })
}
