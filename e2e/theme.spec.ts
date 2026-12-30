import { test, expect, type Page } from "@playwright/test"
import { closeDb, seed } from "./support/db"
import { openTask, signIn, signInAsPhone } from "./support/board"

/** Whether what is written can be read, in the light and in the dark, on every page. */

test.afterAll(async () => {
  await closeDb()
})

/**
 * Every text that is too close to what is behind it: 4.5 to 1, or 3 to 1 when it is large or
 * a sign, as a tick is.
 * What can't be used just then, or is for a screen reader alone, does not count.
 */
const tooFaint = (page: Page) =>
  page.evaluate(() => {
    type Colour = [number, number, number, number]
    const read = (css: string): Colour => {
      const [r, g, b, a = 1] = css.match(/[\d.]+/g)!.map(Number)
      return [r, g, b, a]
    }
    const over = ([r, g, b, a]: Colour, [R, G, B]: Colour): Colour => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1]
    const light = ([r, g, b]: Colour) => {
      const part = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
      return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b)
    }
    const behind = (el: Element | null): Colour => {
      if (!el) return [255, 255, 255, 1]
      const own = read(getComputedStyle(el).backgroundColor)
      return own[3] === 1 ? own : over(own, behind(el.parentElement))
    }
    const found = new Set<string>()
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const said = texts.currentNode.textContent!.trim()
      const el = texts.currentNode.parentElement!
      if (!said || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) || /^\p{Extended_Pictographic}/u.test(said)) continue
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      if (box.width < 2 || box.height < 2 || style.visibility === "hidden" || style.clipPath !== "none") continue
      let seen = 1
      for (let e: Element | null = el; e; e = e.parentElement) seen *= Number(getComputedStyle(e).opacity)
      if (seen < 1 || el.closest(":disabled, [aria-hidden=true], .sr-only")) continue
      const [back, own] = [behind(el), read(el.closest("svg") ? style.fill : style.color)]
      if (own[3] === 0) continue // the tick of what is still to be done
      const [a, b] = [light(over(own, back)), light(back)].sort((x, y) => y - x)
      const size = parseFloat(style.fontSize)
      const large = !/[\p{L}\p{N}]/u.test(said) || size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700)
      const contrast = (a + 0.05) / (b + 0.05)
      if (contrast < (large ? 3 : 4.5)) found.add(`${contrast.toFixed(1)} "${said.slice(0, 40)}" ${el.className}`)
    }
    return [...found]
  })

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA")

for (const theme of ["light", "dark"] as const) {
  test(`every page can be read in the ${theme}`, async ({ page, request }) => {
    test.setTimeout(90_000)
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width: 1366, height: 900 })
    await seed(
      [
        { title: "LATE", order: 1, due: inDays(-2), estimateMin: 300, tag: "errand", list: "Work" },
        { title: "TODAY", order: 2, due: inDays(0), repeats: "daily", estimateMin: 30, goal: "Run" },
        { title: "SOON", order: 3, due: inDays(3), reminder: `${inDays(3)} 09:00` },
        { title: "DONE", order: 4, status: "completed", focused: true },
        { title: "STEP", order: 5, stepOf: "TODAY" },
      ],
      { habit: "Read", savedView: "Urgent" },
    )
    // Each colour has a button in it.
    const headers = await signInAsPhone(request)
    for (const color of ["primary", "success", "warning", "danger"]) {
      await request.post("/api/v1/goals", { headers, data: { title: `Goal in ${color}`, color, progressType: "manual" } })
      const water = { name: `Habit in ${color}`, color, frequencyType: "daily", goalType: "amount", targetAmount: 8 }
      await request.post("/api/v1/habits", { headers, data: water })
    }
    const bad: string[] = []
    const look = async (what: string) => {
      await page.waitForLoadState("networkidle")
      bad.push(...(await tooFaint(page)).map((line) => `${what}: ${line}`))
    }
    await page.goto("/auth/signin")
    await look("sign in")
    await signIn(page)
    for (const path of [
      "/today", "/upcoming", "/dashboard", "/tasks", "/tasks?view=list", "/tasks?view=calendar", "/tasks?view=matrix",
      "/habits", "/goals", "/timer", "/settings", "/nonsense",
    ]) {
      await page.goto(path)
      await look(path)
    }
    await page.goto("/habits")
    await page.getByRole("button", { name: /^0\/8/ }).first().click()
    await page.keyboard.type("3")
    await expect(page.getByRole("button", { name: "Add, makes 3" })).toHaveCSS("opacity", "1")
    await look("the amount of a habit")
    await page.goto("/today")
    await openTask(page, "TODAY")
    await look("an open task")
    await page.goto("/tasks")
    await page.getByRole("button", { name: "Filter" }).click()
    await page.getByRole("button", { name: "High", exact: true }).click()
    await look("a filter")
    await page.getByRole("button", { name: "+ New Task" }).click()
    await look("a new task")
    expect(bad).toEqual([])
  })
}

test("the choice of this browser wins over the device, from the first page on", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await seed([])
  await signIn(page)
  const back = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const light = await back()
  await page.goto("/settings")
  await page.getByText("Dark", { exact: true }).click()
  const dark = await back()
  expect(dark).not.toBe(light)
  await page.goto("/today", { waitUntil: "commit" })
  await expect.poll(back).toBe(dark)
  await page.goto("/settings")
  await expect(page.getByRole("radio", { name: "Dark" })).toBeChecked()
  await page.getByRole("group", { name: "Appearance" }).getByText("Like this device").click()
  expect(await back()).toBe(light)
})
