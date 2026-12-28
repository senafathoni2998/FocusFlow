import { test, expect, type Page } from "@playwright/test"
import { ageFocusSessions, closeDb, readFocusSessions, remindNow, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * The focus timer across pages, reloads and time.
 *
 * It used to count ticks in the memory of /timer. The unit tests cover the rules;
 * what only a browser can show is that a session outlives the page it was started
 * on, and that what it leaves behind is what the dashboard adds up.
 */

test.afterAll(async () => {
  await closeDb()
})

/** Through the menu, as people do: the page changes without being loaded anew. */
async function open(page: Page, name: "Tasks" | "Goals") {
  await page.getByRole("button", { name: new RegExp(`${name}$`) }).click()
  await page.waitForURL(`**/${name.toLowerCase()}`)
}

const dock = (page: Page) => page.getByRole("region", { name: "Focus timer" })

test("a session goes on across pages, a reload and a closed lid, and counts once", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await page.clock.install()
  await signIn(page)
  await page.goto("/timer")
  await page.getByRole("combobox").selectOption({ label: "ALPHA" })
  await page.getByRole("button", { name: "Start" }).dblclick()
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible()
  expect(await readFocusSessions()).toEqual(["pomodoro running"])

  await open(page, "Tasks")
  await expect(dock(page)).toContainText("ALPHA")
  await expect(dock(page)).toContainText(/2[45]:\d\d/)

  await page.clock.fastForward("10:00")
  await expect(dock(page)).toContainText(/14:\d\d/)
  await page.reload()
  await expect(dock(page)).toContainText(/14:\d\d/)

  // Three hours with the lid closed, for the browser and for the server. Meanwhile
  // no timer runs: what had ten minutes to go still has them when it is opened.
  await ageFocusSessions("3 hours")
  await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + 3 * 3_600_000)
  await page.clock.runFor(1000)
  await expect(page.getByRole("alert").filter({ hasText: "Focus time is over" })).toBeVisible()
  expect(await readFocusSessions()).toEqual(["pomodoro completed 25 min"])

  // A break, and a session thrown away after a while. Neither is focus time.
  await page.goto("/timer")
  page.on("dialog", (d) => d.accept())
  for (const kind of ["Short Break", "Focus"]) {
    await page.getByRole("button", { name: kind, exact: true }).click()
    await page.getByRole("button", { name: "Start" }).click()
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible()
    await ageFocusSessions("7 minutes")
    await page.getByRole("button", { name: "Reset" }).click()
  }
  await expect
    .poll(readFocusSessions)
    .toEqual(["pomodoro completed 25 min", "short-break cancelled 5 min", "pomodoro cancelled 7 min"])
  await page.goto("/dashboard")
  await expect(page.getByText("Total Focus Time").locator("../..")).toContainText("25m")
  await expect(page.getByText("2 total sessions")).toBeVisible()
})

test("a session is as long as was set, and counts towards the goal of the day", async ({ page }) => {
  await seed([])
  await page.clock.install()
  await signIn(page)
  await page.goto("/timer")
  await page.getByRole("button", { name: "Lengths and goal" }).click()
  await page.getByLabel("Focus", { exact: true }).fill("2")
  await page.getByLabel("Focus in a day").fill("4")
  await expect(page.getByText("0m of 4m focus today, 4m to go")).toBeVisible() // so it is saved
  await page.getByRole("button", { name: "Start" }).click()
  await expect(page.getByText(/^01:\d\d$/)).toBeVisible()

  await ageFocusSessions("3 minutes")
  await page.clock.setSystemTime((await page.evaluate(() => Date.now())) + 3 * 60_000)
  await page.clock.runFor(1000)
  await expect(page.getByText("2m of 4m focus today, 2m to go")).toBeVisible()
  expect(await readFocusSessions()).toEqual(["pomodoro completed 2 min"])

  await page.goto("/today")
  await expect(page.getByText("2m of 4m focus today, 2m to go")).toBeVisible()
  await page.goto("/settings")
  await expect(page.getByLabel("Focus", { exact: true })).toHaveValue("2")
})

test("two tabs show the same session", async ({ page, context }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await signIn(page)
  const other = await context.newPage()
  await other.goto("/goals")
  await page.goto("/timer")
  await page.getByRole("button", { name: "Start" }).click()
  await expect(dock(other)).toContainText(/2[45]:\d\d/)

  await dock(other).getByRole("button", { name: "Pause" }).click()
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible()
})

test("it is still there when the page is left before the server has answered", async ({ page }) => {
  await seed([{ title: "ALPHA", order: 10 }])
  await signIn(page)
  await page.goto("/timer")
  let asked = false
  await page.route("**/timer", async (route) => {
    if (route.request().postData()?.includes("pomodoro")) {
      asked = true
      await new Promise((r) => setTimeout(r, 1500))
    }
    await route.continue()
  })
  await page.getByRole("button", { name: "Start" }).click()
  await expect.poll(() => asked).toBe(true)
  await open(page, "Goals")
  await expect(dock(page)).toBeHidden()

  await expect(dock(page)).toContainText(/2[45]:\d\d/)
})

for (const [device, viewport] of [["wide screen", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`nothing covers it on a ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await seed([{ title: "ALPHA", order: 10 }])
    await signIn(page)
    await page.goto("/timer")
    await page.getByRole("button", { name: "Start" }).click()
    await expect(page.getByRole("button", { name: "Pause" })).toBeVisible()
    await remindNow("ALPHA")
    await page.goto("/tasks")

    const banner = page.getByRole("alert").filter({ hasText: "Reminder" })
    await expect(banner).toBeVisible()
    const top = (await dock(page).boundingBox())!.y
    const bottomOf = async (what: typeof banner) => {
      const box = (await what.boundingBox())!
      return box.y + box.height
    }
    await expect.poll(() => bottomOf(banner)).toBeLessThan(top)
    await expect.poll(() => bottomOf(page.getByRole("button", { name: "Open chat assistant" }))).toBeLessThan(top)
  })
}

test("the task can be read on a computer in dark mode", async ({ page }) => {
  // The app is light only. Its text went white there, on a list that stayed light.
  await page.emulateMedia({ colorScheme: "dark" })
  await seed([])
  await signIn(page)
  await page.goto("/timer")
  const brightness = await page.getByRole("combobox").evaluate((list) => {
    const sum = (rgb: string) => rgb.match(/\d+/g)!.slice(0, 3).reduce((all, c) => all + Number(c), 0) / 3
    const { color, backgroundColor } = getComputedStyle(list)
    return { text: sum(color), behind: sum(backgroundColor) }
  })
  expect(brightness.behind - brightness.text).toBeGreaterThan(150)
})
