import { test, expect, type Page } from "@playwright/test"
import { closeDb, readColumn, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * Editing on the board, with a real pointer, a real keyboard and real layout: a
 * dialog is drawn over its card, and what is done in it used to reach the card.
 */

test.use({ viewport: { width: 1440, height: 900 } })

test.afterAll(async () => {
  await closeDb()
})

const dialog = (page: Page) => page.getByRole("dialog", { name: "Edit task" })

async function edit(page: Page) {
  await signIn(page)
  await page.goto("/tasks")
  await page.getByRole("button", { name: "Edit", exact: true }).first().click()
  await expect(dialog(page)).toBeVisible()
}

test("selecting text in the form does not drag the card behind it", async ({ page }) => {
  await seed([{ title: "ALPHA beta gamma delta", order: 10 }, { title: "BRAVO", order: 20 }])
  await edit(page)

  const title = page.getByLabel("Title *")
  const box = (await title.boundingBox())!
  const y = box.y + box.height / 2
  await page.mouse.move(box.x + 200, y)
  await page.mouse.down()
  await page.mouse.move(box.x + 14, y, { steps: 15 })
  await page.mouse.up()
  expect(await title.evaluate((i: HTMLInputElement) => i.selectionEnd! - i.selectionStart!)).toBeGreaterThan(5)

  await page.getByRole("button", { name: "Save Changes", exact: true }).click()
  await expect(dialog(page)).toBeHidden()
  expect(await readColumn()).toEqual([["ALPHA beta gamma delta", 10], ["BRAVO", 20]])
})

test("the form of a finished task is not see-through like its card", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 10, status: "completed" }])
  await edit(page)
  const opacity = await page.getByLabel("Title *").evaluate((el) => {
    let seen = 1
    for (let e: Element | null = el; e; e = e.parentElement) seen *= Number(getComputedStyle(e).opacity)
    return seen
  })
  expect(opacity).toBe(1)
})

test("with the keyboard alone", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await edit(page)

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
  await expect(dialog(page)).toBeHidden()
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeFocused()

  // Something was: it asks first.
  await page.keyboard.press("Enter")
  await page.getByLabel("Title *").fill("ALPHA, and more")
  page.once("dialog", (question) => question.dismiss())
  await page.keyboard.press("Escape")
  await expect(page.getByLabel("Title *")).toHaveValue("ALPHA, and more")
  page.once("dialog", (question) => question.accept())
  await page.keyboard.press("Escape")
  await expect(dialog(page)).toBeHidden()
})

for (const width of [1024, 1440]) {
  test(`a card keeps its buttons inside at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await seed([{
      title: "ALPHA", order: 10, due: "2026-12-30", repeats: "weekly",
      reminder: "2026-12-30 02:00", estimateMin: 120,
    }])
    await signIn(page)
    await page.goto("/tasks")
    const card = page.locator("div.bg-white", { has: page.getByRole("heading", { name: "ALPHA" }) }).last()
    const edges = async (l: typeof card) => {
      const b = (await l.boundingBox())!
      return { left: b.x, right: b.x + b.width }
    }
    const inside = await edges(card)
    for (const part of [card.getByRole("button", { name: "Delete" }), card.getByText(/Due:/), card.getByTitle("Repeats")]) {
      const at = await edges(part)
      expect(at.left).toBeGreaterThanOrEqual(inside.left)
      expect(at.right).toBeLessThanOrEqual(inside.right)
    }
  })
}
