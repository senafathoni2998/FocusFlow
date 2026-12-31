import { test, expect } from "./support/test"
import { closeDb, readColumn, readDue, readReminders, readSeries, seed } from "./support/db"
import { openTask, signIn } from "./support/board"

/**
 * The task forms, where what matters is out of a unit test's reach: a browser in
 * one time zone talking to a server in another, and whether a dialog fits a
 * real screen.
 */

test.afterAll(async () => {
  await closeDb()
})

test.describe("reminders, for someone in Jakarta (UTC+7)", () => {
  // Tall, so that what fits on a laptop is the other describe's business.
  test.use({ timezoneId: "Asia/Jakarta", viewport: { width: 1280, height: 1200 } })

  test("changing a task leaves its reminder where it was, and one more means what it said", async ({ page }) => {
    await seed([{ title: "ALPHA", order: 10, reminder: "2026-12-30 02:00" }]) // 09:00 in Jakarta
    await signIn(page)
    await page.goto("/tasks")

    const panel = await openTask(page, "ALPHA")
    await panel.getByLabel("Notes").fill("By phone")
    await expect(panel.getByText("Saved", { exact: true })).toBeVisible()
    expect(await readReminders()).toEqual(["2026-12-30 02:00"])

    await panel.getByLabel("Reminder time").fill("2026-12-31T09:00")
    await page.keyboard.press("Escape")
    await expect(panel).toBeHidden()
    expect(await readReminders()).toEqual(["2026-12-30 02:00", "2026-12-31 02:00"])
  })

  test("a time left in the input is saved, and means what it said", async ({ page }) => {
    await seed([])
    await signIn(page)
    await page.goto("/tasks")

    await page.getByRole("button", { name: "+ New Task" }).click()
    await page.getByLabel("Title *").fill("Call the bank")
    await page.getByLabel("Reminder time").fill("2026-12-30T09:00")
    await page.getByRole("button", { name: "Create Task" }).click()
    await expect(page.getByRole("heading", { name: "Create New Task" })).toBeHidden()

    expect(await readReminders()).toEqual(["2026-12-30 02:00"])
  })
})

test("a year that was mistyped is not taken, and one that was before can be put right", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 10, due: "0202-12-28" }, { title: "BRAVO", order: 20 }])
  await signIn(page)
  // This page did not load any more, and with it went the way to put it right.
  await page.goto("/tasks")
  const panel = await openTask(page, "ALPHA")
  await expect(panel.getByLabel("Due", { exact: true })).toHaveValue("0202-12-28")
  await panel.getByLabel("Due", { exact: true }).fill("2026-12-28")
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await expect.poll(() => readDue("ALPHA")).toBe("2026-12-28")

  await page.getByRole("button", { name: "+ New Task" }).click()
  await page.getByLabel("Title *").fill("CHARLIE")
  await page.getByLabel("Due Date").fill("0202-12-28")
  await page.getByRole("button", { name: "Create Task" }).click()
  await expect(page.getByLabel("Title *")).toHaveValue("CHARLIE")
  expect((await readColumn()).map(([title]) => title)).toEqual(["ALPHA", "BRAVO"])
  await page.getByLabel("Due Date").fill("2026-12-28")
  await page.getByRole("button", { name: "Create Task" }).click()
  await expect(page.getByRole("heading", { name: "Create New Task" })).toBeHidden()
  expect(await readDue("CHARLIE")).toBe("2026-12-28")
})

test.describe("on a 1366x768 laptop", () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test("why a task was not saved can be seen from the button", async ({ page }) => {
    await seed([{ title: "ALPHA", order: 10 }])
    await signIn(page)
    await page.goto("/tasks")
    const why = page.getByText("A tag can have at most 50 characters.")

    // The button is at the bottom of the form, and what it had to say was at the top.
    await page.getByRole("button", { name: "+ New Task" }).click()
    await page.getByLabel("Title *").fill("BRAVO")
    await page.getByLabel(/^Tags/).fill("x".repeat(51))
    await page.getByRole("button", { name: "Create Task" }).click()
    await expect(why).toBeInViewport({ ratio: 1 })

    await page.goto("/tasks")
    await openTask(page, "ALPHA")
    await page.getByLabel(/^Tags/).fill("x".repeat(51))
    await page.keyboard.press("Enter")
    await expect(why).toBeInViewport({ ratio: 1 })
  })

  test("the whole New Task form can be reached", async ({ page }) => {
    await seed([])
    await signIn(page)
    await page.goto("/tasks")
    await page.getByRole("button", { name: "+ New Task" }).click()

    // Its title was above the top edge and its buttons below the bottom one,
    // with nothing to scroll.
    await expect(page.getByRole("heading", { name: "Create New Task" })).toBeInViewport({ ratio: 1 })
    const create = page.getByRole("button", { name: "Create Task" })
    await create.scrollIntoViewIfNeeded()
    await expect(create).toBeInViewport({ ratio: 1 })
  })
})

test.describe("a due date, for someone in New York (UTC-5)", () => {
  test.use({ timezoneId: "America/New_York" })

  test("is the same day wherever it is shown, and after a save", async ({ page }) => {
    await seed([
      { title: "ALPHA", order: 10, due: "2026-12-30", repeats: "daily" },
      { title: "BETA", order: 20, due: "2026-12-30", goal: "Move house" },
    ])
    await signIn(page)
    await page.goto("/tasks")

    await expect(page.getByText("Wed, Dec 30")).toHaveCount(2)
    const panel = await openTask(page, "ALPHA")
    await expect(panel.getByLabel("Due", { exact: true })).toHaveValue("2026-12-30")
    await panel.getByLabel("Notes").fill("By phone")
    await expect(panel.getByText("Saved", { exact: true })).toBeVisible()
    expect(await readSeries("ALPHA")).toMatchObject({ due: "2026-12-30" })

    await page.goto("/goals")
    await page.getByRole("button", { name: "Move house", exact: true }).click()
    await expect(page.getByRole("dialog").getByText("Wed, Dec 30")).toBeVisible()
  })
})
