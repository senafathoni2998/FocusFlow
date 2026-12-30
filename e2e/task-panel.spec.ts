import { test, expect } from "@playwright/test"
import { closeDb, readColumn, readReminders, seed } from "./support/db"
import { openTask, signIn, signInAsPhone } from "./support/board"

/** An open task: its address, its place beside the page, and what becomes of what is typed. */

test.afterAll(async () => {
  await closeDb()
})

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA")
const today = () => inDays(0)

test("stands beside the list, and the list goes on working", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await seed([{ title: "ALPHA", order: 1, due: today() }, { title: "BRAVO", order: 2, due: today() }])
  await signIn(page)
  const panel = await openTask(page, "ALPHA")
  const line = page.getByRole("listitem").filter({ hasText: "BRAVO" })
  const [beside, box] = [(await line.boundingBox())!, (await panel.boundingBox())!]
  expect(beside.x + beside.width).toBeLessThanOrEqual(box.x)

  // From one to the next, and the first is saved at once.
  await page.getByLabel("Title", { exact: true }).fill("ALPHA two")
  await openTask(page, "BRAVO")
  await expect(page.getByRole("button", { name: "ALPHA two", exact: true })).toBeVisible()
  // One step back closes it, not one for each that was open.
  await page.goBack()
  await expect(panel).toBeHidden()
  await expect(page).toHaveURL(/today$/)
  await page.goForward()
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("BRAVO")
})

test("covers the page on a phone, and Back closes it", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await seed([{ title: "ALPHA", order: 1, due: today(), estimateMin: 30, tag: "errand" }])
  await signIn(page)
  const panel = await openTask(page, "ALPHA")
  expect(await panel.boundingBox()).toEqual({ x: 0, y: 0, width: 360, height: 740 })
  const over = () => panel.evaluate((el) => Math.max(...[...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect().right)) - innerWidth)
  expect(await over()).toBeLessThanOrEqual(0)
  await page.goBack()
  await expect(panel).toBeHidden()
  await expect(page.getByRole("button", { name: "Finish ALPHA" })).toBeVisible()
})

test("a link to a task opens it, and one to a task that is gone says so", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 1 }])
  await signIn(page)
  await page.goto("/habits?task=e2e-alpha")
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("ALPHA")
  await page.goto("/habits?task=nobody's")
  await expect(page.getByText("This task is gone.")).toBeVisible()
  await page.getByRole("button", { name: "Close" }).click()
  await expect(page).toHaveURL(/habits$/)
})

test("what is changed is in the list behind it, and a new day takes the task along", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 1, due: today(), reminder: `${today()} 09:00` }])
  await signIn(page)
  const panel = await openTask(page, "ALPHA")
  await panel.getByLabel("High").check({ force: true })
  await expect(page.getByRole("listitem").filter({ hasText: "ALPHA" })).toContainText("High priority")
  await panel.getByRole("button", { name: "Next week" }).click()
  await expect(page.getByText("Nothing is due today.")).toBeVisible()
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("ALPHA") // still open
  await expect.poll(readReminders).toEqual([`${inDays(7)} 09:00`]) // at the same hour
})

test("deleting asks nothing, and Undo brings it back with its steps", async ({ page }) => {
  await seed([
    { title: "ALPHA", order: 1, due: today() },
    { title: "Step one", order: 2, stepOf: "ALPHA" },
  ])
  await signIn(page)
  const panel = await openTask(page, "ALPHA")
  await panel.getByRole("button", { name: "Delete this task" }).click()
  await expect(panel).toBeHidden()
  await expect(page.getByText("Nothing is due today.")).toBeVisible()
  expect(await readColumn()).toEqual([])
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(page.getByRole("listitem").filter({ hasText: "ALPHA" })).toContainText("0/1 steps")
  expect((await readColumn()).map(([title]) => title)).toEqual(["ALPHA", "Step one"])
})

test("on a phone the first task of the Tasks page is on the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await seed([{ title: "ALPHA", order: 1, tag: "errand", list: "Work" }])
  await signIn(page)
  await page.goto("/tasks")
  const card = page.getByRole("button", { name: "Finish ALPHA" })
  await expect(card).toBeInViewport()
  const y = Math.round((await card.boundingBox())!.y)
  console.log(`first task of /tasks at y=${y}`)
  expect(y).toBeLessThan(450)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

// The form offers "# Section heading", which looked like any other line.
test("headings and quotes in the notes stand out", async ({ page, request }) => {
  await seed([])
  const headers = await signInAsPhone(request)
  const description = "# Before the meeting\n\nCall them.\n\n> Not before nine"
  await request.post("/api/v1/tasks", { headers, data: { title: "Meeting", description } })
  await signIn(page)
  await page.goto("/tasks")
  const panel = await openTask(page, "Meeting")
  const weight = (text: string) => panel.getByText(text, { exact: true }).evaluate((e) => Number(getComputedStyle(e).fontWeight))
  expect(await weight("Before the meeting")).toBeGreaterThan(await weight("Call them."))
  await expect(panel.locator("blockquote")).toHaveCSS("border-left-width", "2px")
})
