import { test, expect, type Page } from "@playwright/test"
import { closeDb, readColumn, readReminders, readSeries, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * The page that everybody starts on. This browser is on another day than the server,
 * which runs in UTC: behind it in its morning, ahead of it from ten o'clock on.
 */
test.use({ timezoneId: new Date().getUTCHours() < 10 ? "Pacific/Pago_Pago" : "Pacific/Kiritimati" })

test.afterAll(async () => {
  await closeDb()
})

/** The day it is in the browser, or so many days later, as yyyy-mm-dd. */
const day = (page: Page, later = 0) =>
  page.evaluate((n) => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + n).toLocaleDateString("en-CA")
  }, later)

const finish = (page: Page, title: string) => page.getByRole("button", { name: `Finish ${title}` })
const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true })

test("signing in leads to what is due where the user is", async ({ page }) => {
  await seed([
    { title: "Yesterday's", order: 1, due: await day(page, -1) },
    { title: "Today's", order: 2, due: await day(page) },
    { title: "Tomorrow's", order: 3, due: await day(page, 1) },
  ])
  await signIn(page)
  await expect(page.getByRole("region", { name: /^Overdue/ })).toContainText("Yesterday's")
  await expect(page.getByRole("region", { name: /^Today/ })).toContainText("Today's")
  await expect(page.getByText("Tomorrow's")).toBeHidden()

  // One after the other, without going back to the field.
  await page.getByLabel("Quick add a task").click()
  for (const title of ["Buy milk", "Call home"]) {
    await page.keyboard.type(title)
    await page.keyboard.press("Enter")
    await expect(page.getByRole("region", { name: /^Today/ })).toContainText(title)
    await expect(page.getByLabel("Quick add a task")).toHaveValue("")
  }
})

test("one press finishes one task, however long or often", async ({ page }) => {
  const due = await day(page)
  const done = () => readColumn("completed").then((rows) => rows.map(([title]) => title).sort())
  await seed(["ALPHA", "BRAVO", "CHARLIE", "DELTA"].map((title, i) => ({ title, order: i * 10, due })))
  await signIn(page)

  // The next task moves up, to under the mouse.
  const { x, y, width, height } = (await finish(page, "ALPHA").boundingBox())!
  await page.mouse.dblclick(x + width / 2, y + height / 2, { delay: 40 })
  await expect.poll(done).toContain("ALPHA")
  await page.waitForLoadState("networkidle")
  expect(await done()).toEqual(["ALPHA"])

  // And the focus goes on to the next one, with the key still down.
  await finish(page, "BRAVO").focus()
  for (let i = 0; i < 4; i++) await page.keyboard.down("Enter")
  await page.keyboard.up("Enter")
  await expect.poll(done).toContain("BRAVO")
  await page.waitForLoadState("networkidle")
  expect(await done()).toEqual(["ALPHA", "BRAVO"])
})

test("the navigation fits, whatever the width", async ({ page }) => {
  await seed([])
  await signIn(page)
  for (const width of [360, 768, 912, 1023, 1024, 1100, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    const { over, rows } = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      rows: new Set(
        [...document.querySelectorAll<HTMLElement>("nav button")]
          .filter((b) => b.offsetParent)
          .map((b) => Math.round(b.getBoundingClientRect().height / 24)),
      ).size,
    }))
    expect({ width, over }).toEqual({ width, over: 0 })
    expect(rows, `lines of text at ${width}`).toBeLessThanOrEqual(2)
  }
})

test("three tasks finished in a row are gone, and none comes back for a moment", async ({ page }) => {
  const due = await day(page)
  await seed(["ALPHA", "BRAVO", "CHARLIE", "DELTA"].map((title, i) => ({ title, order: i * 10, due })))
  await signIn(page)
  await finish(page, "ALPHA").waitFor()
  await page.evaluate(() => {
    const seen: string[] = ((window as any).cameBack = [])
    const gone = new Set<string>()
    let shown = new Set<string>()
    new MutationObserver(() => {
      const now = new Set([...document.querySelectorAll("[id^=finish-]")].map((b) => b.getAttribute("aria-label")!))
      for (const label of shown) if (!now.has(label)) gone.add(label)
      for (const label of now) if (gone.has(label)) seen.push(label)
      shown = now
    }).observe(document.body, { childList: true, subtree: true })
  })
  for (const title of ["ALPHA", "BRAVO", "CHARLIE"]) await finish(page, title).click()

  await expect.poll(() => readColumn("completed").then((rows) => rows.length)).toBe(3)
  await expect(page.getByRole("button", { name: "3 done today" })).toBeVisible()
  await page.waitForLoadState("networkidle")
  expect(await page.evaluate(() => (window as any).cameBack)).toEqual([])
  await expect(finish(page, "DELTA")).toBeVisible()
})

test("a repeating task can be finished and taken back, with its steps and reminder", async ({ page }) => {
  const [due, next] = [await day(page), await day(page, 7)]
  await seed([
    { title: "Team meeting", order: 1, due, repeats: "weekly", reminder: `${due} 09:00` },
    { title: "Book the room", order: 2, stepOf: "Team meeting", status: "completed" },
    { title: "Send the agenda", order: 3, stepOf: "Team meeting" },
  ])
  await signIn(page)
  await finish(page, "Team meeting").click()
  await expect(page.getByRole("status")).toContainText("Finished “Team meeting”. Next:")
  expect(await readSeries("Team meeting")).toEqual({ status: "todo", due: next, done: 1 })
  expect(await readReminders()).toEqual([`${next} 09:00`])
  expect(await readColumn("completed")).toEqual([])

  await undo(page).click()
  await expect(page.getByRole("region", { name: /^Today/ })).toContainText("1/2 steps")
  // It is on the page before the server has heard of it.
  await expect.poll(() => readSeries("Team meeting")).toEqual({ status: "todo", due, done: 0 })
  expect(await readReminders()).toEqual([`${due} 09:00`])
  expect((await readColumn("completed")).map(([title]) => title)).toEqual(["Book the room"])
})

test("what is overdue is put on today, and its series stays where it was", async ({ page }) => {
  const [due, today] = [await day(page, -3), await day(page)]
  await seed([
    { title: "Pay rent", order: 1, due, repeats: "weekly" },
    { title: "Water the plants", order: 2, due: await day(page, -1) },
  ])
  await signIn(page)
  await page.getByRole("button", { name: "Move all to today" }).click()
  await expect(page.getByRole("region", { name: /^Overdue/ })).toBeHidden()
  await expect.poll(async () => (await readSeries("Pay rent")).due).toBe(today)

  await finish(page, "Pay rent").click()
  await expect(page.getByRole("status")).toContainText("Next:")
  // Four days from now: a week after it was due, not a week after it was done.
  expect(await readSeries("Pay rent")).toEqual({ status: "todo", due: await day(page, 4), done: 1 })

  await undo(page).click()
  await expect.poll(async () => (await readSeries("Pay rent")).due).toBe(today)
})

test("on a phone the first task is on the first screen, and a menu is not cut off", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const due = await day(page)
  await seed(Array.from({ length: 9 }, (_, i) => ({ title: `Task ${i + 1}`, order: i, due })))
  await signIn(page)
  await expect(finish(page, "Task 1")).toBeInViewport()
  expect((await finish(page, "Task 1").boundingBox())!.y).toBeLessThan(370)

  for (const title of ["Task 1", "Task 5", "Task 9"]) {
    const button = page.getByRole("button", { name: `Move ${title}` })
    await button.scrollIntoViewIfNeeded()
    await button.click()
    for (const item of await page.getByRole("menuitem").all()) {
      await expect(item).toBeInViewport({ ratio: 1 })
      await item.click({ trial: true }) // nothing lies over it, such as the chat button
    }
    await page.keyboard.press("Escape")
  }
})

test("without a connection a task is not lost, and the page says so", async ({ page, context }) => {
  await seed([{ title: "ALPHA", order: 1, due: await day(page) }])
  await signIn(page)
  await finish(page, "ALPHA").waitFor()
  await context.setOffline(true)
  await finish(page, "ALPHA").click()
  await expect(page.getByRole("alert").filter({ hasText: /couldn't reach the server/i })).toBeVisible()
  await expect(finish(page, "ALPHA")).toBeVisible()
  await expect(page).toHaveURL(/today$/)

  await context.setOffline(false)
  await finish(page, "ALPHA").click()
  await expect.poll(() => readColumn("completed").then((rows) => rows.length)).toBe(1)
})

test("what was put off too often asks for a decision", async ({ page }) => {
  await seed([{ title: "ATTIC", order: 1, due: await day(page, -1) }, { title: "TAXES", order: 2, due: await day(page, -20) }])
  await signIn(page)
  const link = page.getByRole("link", { name: "1 task needs a decision" })
  await expect(link).toBeVisible()
  // Three times to tomorrow, each with the note of the one before still there.
  for (let i = 0; i < 3; i++) {
    await page.goto("/upcoming")
    await page.getByRole("button", { name: "Move ATTIC" }).click()
    await page.getByRole("menuitem", { name: i % 2 ? /^Today/ : /^Tomorrow/ }).click()
    await expect(page.getByRole("status").filter({ hasText: "Moved" })).toBeVisible()
    await page.waitForLoadState("networkidle")
  }
  await page.goto("/dashboard#decide")
  await expect(page.getByRole("region", { name: /^Needs a decision/ })).toContainText("Late for 2 weeks")
  await page.getByRole("button", { name: "Let go of TAXES" }).click()
  await expect(page.getByRole("region", { name: /^Needs a decision/ })).toBeHidden()
  // It leaves the card before it is saved.
  await expect.poll(async () => (await readColumn("wont-do")).map(([title]) => title)).toEqual(["TAXES"])
})
