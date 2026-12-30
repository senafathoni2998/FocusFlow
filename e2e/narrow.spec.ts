import { test, expect, type APIRequestContext, type Page } from "./support/test"
import { closeDb, seed } from "./support/db"
import { signIn, signInAsPhone } from "./support/board"

/** Whether there is room for everything: on a phone, and beside an open task on a laptop. */

test.afterAll(async () => {
  await closeDb()
})

const LONG = "Learn enough Japanese to read the menu of a restaurant"
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA")

async function fill(request: APIRequestContext) {
  await seed(
    [
      { title: "LATE", order: 1, due: inDays(-2), estimateMin: 300, tag: "errand", list: "Work" },
      { title: "Prepare the quarterly figures for the meeting with the accountant", order: 2, due: inDays(0), reminder: `${inDays(1)} 09:00` },
      { title: "SOON", order: 3, due: inDays(3) },
      { title: "DONE", order: 4, status: "completed" },
      { title: "STEP", order: 5, stepOf: "LATE" },
    ],
    { habit: "Read", savedView: "Urgent" },
  )
  const headers = await signInAsPhone(request)
  for (const [path, data] of [
    ["goals", { title: LONG, icon: "📚", progressType: "manual", manualProgress: 35, targetDate: inDays(40) }],
    ["goals", { title: "Run", icon: "WW", progressType: "numeric", currentValue: 42.2, targetValue: 100, unit: "km" }],
    ["habits", { name: LONG, icon: "📖", frequencyType: "daily" }],
    ["habits", { name: "Drink water", icon: "💧", frequencyType: "daily", goalType: "amount", targetAmount: 8, unit: "glasses" }],
  ] as const) {
    expect((await request.post(`/api/v1/${path}`, { headers, data })).ok()).toBe(true)
  }
}

/** What a finger cannot hit, or what lies on something else. Links within a text are as high as the text. */
const crowded = (page: Page) =>
  page.evaluate(() => {
    const name = (e: Element) => `"${(e.getAttribute("aria-label") || e.textContent || "").trim().replace(/\s+/g, " ").slice(0, 45)}"`
    const all = [...document.querySelectorAll("button, a[href], [role=button]")].filter((e) => {
      const { width, height } = e.getBoundingClientRect()
      const { visibility, display } = getComputedStyle(e)
      return width > 1 && height > 1 && visibility !== "hidden" && display !== "inline" && !e.closest(".sr-only")
    })
    /** Without its sign, if there is nothing else in it: how wide a "✕" is depends on the fonts of the device. */
    const room = (e: Element) => {
      const { width, height } = e.getBoundingClientRect()
      if (!(e instanceof HTMLElement) || e.textContent!.trim().length !== 1) return { width, height }
      e.style.fontSize = "0"
      const without = e.getBoundingClientRect().width
      e.style.fontSize = ""
      return { width: without, height }
    }
    const small = all.filter((e) => {
      const { width, height } = room(e)
      return width < 24 || height < 20
    })
    const fixed = (e: Element | null): boolean => !!e && (/fixed|sticky/.test(getComputedStyle(e).position) || fixed(e.parentElement))
    const inPage = all.filter((e) => !fixed(e)).map((e) => ({ e, r: e.getBoundingClientRect() }))
    const over = inPage.flatMap(({ e, r }, i) =>
      inPage.slice(i + 1).filter(({ e: f, r: s }) => {
        const [w, h] = [Math.min(r.right, s.right) - Math.max(r.left, s.left), Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top)]
        return w > 2 && h > 2 && !e.contains(f) && !f.contains(e)
      }).map(({ e: f }) => `${name(e)} lies on ${name(f)}`),
    )
    const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth
    // A chart cuts off what sticks out of it. Less than a letter is only the room around one.
    const cut = [...document.querySelectorAll<SVGTextElement>("svg text")].filter((e) => {
      const [r, chart] = [e.getBoundingClientRect(), e.ownerSVGElement!.getBoundingClientRect()]
      return r.width > 0 && (r.left < chart.left - 4 || r.right > chart.right + 4)
    })
    return [
      ...small.map((e) => { const r = room(e); return `${name(e)} is ${Math.round(r.width)} by ${Math.round(r.height)}` }),
      ...over,
      ...cut.map((e) => `"${e.textContent}" is cut off by its chart`),
      ...(wide > 0 ? [`${wide} pixels wider than the screen`] : []),
    ]
  })

/** What cannot be moved out from under the button of the assistant. */
const covered = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight)
    const b = document.querySelector('[aria-label="Open chat assistant"]')!.getBoundingClientRect()
    return [...document.querySelectorAll("main *")]
      .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || e.matches("button, input, svg"))
      .filter((e) => {
        const r = e.getBoundingClientRect()
        return r.width > 1 && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom
      })
      .map((e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 45))
  })

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test("everything can be read and hit, and nothing stays under the assistant", async ({ page, request }) => {
    test.setTimeout(90_000)
    await fill(request)
    await signIn(page)
    const bad: string[] = []
    const look = async (what: string) => bad.push(...(await crowded(page)).map((line) => `${what}: ${line}`))
    for (const path of ["/today", "/upcoming", "/tasks", "/tasks?view=calendar", "/tasks?view=matrix", "/habits", "/goals", "/timer", "/dashboard", "/settings"]) {
      await page.goto(path)
      await page.waitForLoadState("networkidle")
      await look(path)
      bad.push(...(await covered(page)).map((line) => `${path}: "${line}" is under the assistant`))
    }
    await page.goto("/tasks")
    await page.getByRole("navigation", { name: "Smart lists" }).getByRole("button").first().click()
    await look("the lists")
    await page.goto("/tasks")
    await page.getByRole("button", { name: "Filter" }).click()
    await look("the filters")
    await page.getByRole("button", { name: /^Prepare the quarterly/ }).first().click()
    await expect(page.getByRole("button", { name: /^Remove reminder/ })).toBeVisible()
    await look("an open task")
    for (const [path, name] of [["/goals", "Run"], ["/habits", "Drink water"]]) {
      await page.goto(path)
      await page.getByRole("button", { name, exact: true }).click()
      await expect(page.getByRole("dialog")).toBeVisible()
      await look(`${name} by itself`)
    }
    await page.goto("/habits")
    await page.getByRole("button", { name: /^0\/8 glasses/ }).click()
    await page.keyboard.type("3")
    // At the top, where the keyboard of a phone does not lie on its buttons.
    expect((await page.getByRole("dialog").boundingBox())!.y).toBeLessThan(40)
    await look("the amount of a habit")
    expect(bad).toEqual([])
  })

  for (const path of ["/goals", "/habits"]) {
    test(`the names on ${path} are there to be read`, async ({ page, request }) => {
      await fill(request)
      await signIn(page)
      await page.goto(path)
      const name = page.getByRole("button", { name: LONG, exact: true })
      // Over several lines if it has to, with nothing cut off.
      const { width, cut } = await name.evaluate((e) => ({ width: e.getBoundingClientRect().width, cut: e.scrollWidth > e.clientWidth + 1 }))
      expect(width).toBeGreaterThan(200)
      expect(cut).toBe(false)
    })
  }

  test("the name of a goal is beside its icon, also when that is two letters", async ({ page, request }) => {
    await fill(request)
    await signIn(page)
    await page.goto("/goals")
    const icon = (await page.getByText("WW", { exact: true }).boundingBox())!
    const name = (await page.getByRole("button", { name: "Run", exact: true }).boundingBox())!
    expect(name.x).toBeGreaterThan(icon.x + 30)
    expect(name.y).toBeLessThan(icon.y + icon.height)
  })
})

test("the board keeps its words whole beside an open task", async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await fill(request)
  await signIn(page)
  await page.goto("/tasks")
  const card = page.getByRole("heading", { name: /^Prepare the quarterly/ })
  const lists = page.getByRole("navigation", { name: "Smart lists" })
  await expect(lists.getByRole("button", { name: /Inbox/ })).toBeVisible()
  await card.click()
  await expect(page.getByLabel("Close")).toBeVisible()
  await expect.poll(() => card.evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(130)
  // The lists make room, and are still one click away.
  await expect(lists.getByRole("button", { name: /Inbox/ })).toBeHidden()
  await lists.getByRole("button").first().click()
  await expect(lists.getByRole("button", { name: /Inbox/ })).toBeVisible()
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 1600, height: 900 })
  await expect(lists.getByRole("button", { name: /Inbox/ })).toBeVisible()
})
