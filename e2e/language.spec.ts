import { test, expect, type Page } from "@playwright/test"
import { INDONESIAN } from "../src/lib/i18n/indonesian"
import { closeDb, seed } from "./support/db"
import { signIn } from "./support/board"

/** Whether a browser that wants Indonesian is spoken to in it, on every page and in every form. */

test.use({ locale: "id-ID" })

test.afterAll(async () => {
  await closeDb()
})

/** What stands for a key in English: without what only tells two Indonesian words apart. */
const plain = (key: string) => key.replace(/\|[a-z]+$/, "")
const asPattern = (text: string) =>
  new RegExp(`^${text.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\w+\}/g, "([\\s\\S]+?)")}$`)

/** The English that is said otherwise in Indonesian, as it is and with something filled in. */
const said = new Set(Object.values(INDONESIAN))
const differs = Object.entries(INDONESIAN).filter(([english, indonesian]) => plain(english) !== indonesian)
const whole = new Set(differs.map(([english]) => plain(english)).filter((english) => !said.has(english)))
const shaped = differs
  .filter(([english]) => /\{\w+\}/.test(english) && /[a-z]{2}/i.test(english.replace(/\{\w+\}/g, "")))
  .map(([english, indonesian]) => ({ english: asPattern(plain(english)), indonesian: asPattern(indonesian) }))

const isEnglish = (text: string) =>
  [text, text.replace(/^[^\p{L}\p{N}"“(+]+/u, "")].some(
    (one) => whole.has(one) || shaped.some(({ english, indonesian }) => english.test(one) && !indonesian.test(one)),
  )

/** Every text and label on the page, seen or for a screen reader. */
const texts = (page: Page) =>
  page.evaluate(() => {
    const found = new Set<string>([document.title])
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement!
      if (!el.closest("script, style, noscript, next-route-announcer")) found.add(walker.currentNode.textContent!)
    }
    for (const el of document.body.querySelectorAll("[aria-label], [placeholder], [title], [alt]")) {
      for (const name of ["aria-label", "placeholder", "title", "alt"]) found.add(el.getAttribute(name) ?? "")
    }
    return [...found].map((text) => text.trim()).filter(Boolean)
  })

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA")

test("an Indonesian browser is spoken to in Indonesian, until English is chosen", async ({ page }) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1366, height: 900 })
  // Names of my own that are no words of the app.
  await seed(
    [
      { title: "LATE", order: 1, due: inDays(-10), estimateMin: 300, tag: "errand", list: "Work" },
      { title: "TODAY", order: 2, due: inDays(0), repeats: "weekly", estimateMin: 30, goal: "Marathon" },
      { title: "SOON", order: 3, due: inDays(3), reminder: `${inDays(3)} 09:00` },
      { title: "DONE", order: 4, status: "completed", focused: true },
      { title: "STEP", order: 5, stepOf: "TODAY" },
      { title: "MANY1", order: 6, due: inDays(1) },
      { title: "MANY2", order: 7, due: inDays(1) },
      { title: "MANY3", order: 8, due: inDays(1) },
      { title: "MANY4", order: 9, due: inDays(1) },
    ],
    { habit: "Lari", savedView: "Mendesak" },
  )

  const english: string[] = []
  const look = async (where: string) => {
    await page.waitForLoadState("networkidle")
    const found = await texts(page)
    expect(found.length, where).toBeGreaterThan(3)
    english.push(...found.filter(isEnglish).map((text) => `${where}: ${text}`))
  }
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true })
  const close = () => page.keyboard.press("Escape")

  for (const path of ["/", "/auth/signin", "/auth/signup", "/nonsense"]) {
    await page.goto(path)
    await look(path)
  }
  await signIn(page)
  await expect(page.locator("html")).toHaveAttribute("lang", "id")

  for (const path of [
    "/today", "/upcoming", "/dashboard", "/tasks", "/tasks?view=list", "/tasks?view=calendar", "/tasks?view=matrix",
    "/habits", "/goals", "/timer", "/settings", "/nonsense",
  ]) {
    await page.goto(path)
    await look(path)
  }

  // Today: the menu of a line, and what is said when a task is finished.
  await page.goto("/today")
  await page.waitForLoadState("networkidle")
  await button("Pindahkan TODAY").click()
  await look("the menu of a task")
  await close()
  await button("Selesaikan LATE").click()
  await expect(button("Urungkan")).toBeVisible()
  await look("a task finished")
  await button("Urungkan").click()

  // The open task.
  await button("TODAY").click()
  await expect(page.getByLabel("Judul", { exact: true })).toHaveValue("TODAY")
  await look("an open task")
  await page.getByPlaceholder("Tambah langkah").fill("x")
  await look("a step typed")
  await page.getByPlaceholder("Tambah langkah").fill("")

  // Upcoming.
  await page.goto("/upcoming")
  await page.waitForLoadState("networkidle")
  await button("Jam per hari").click()
  await look("the hours of a day")
  await button("Susun").click()
  await look("the week arranged")

  // Tasks: the filters, the new form, a list and the search.
  await page.goto("/tasks")
  await page.waitForLoadState("networkidle")
  await button("Saring").click()
  await button("Tanggal lainnya").click()
  await look("the filters")
  await button("+ Tugas baru").click()
  await page.getByRole("dialog").getByLabel("Ulangi").selectOption("weekly")
  await page.getByRole("dialog").getByLabel("Berakhir").selectOption("times")
  await look("a new task")
  await page.reload()
  await page.waitForLoadState("networkidle")
  await button("Ubah daftar Work").click()
  await look("a list being edited")
  await close()
  const search = page.getByRole("dialog", { name: "Cari" })
  // The shortcut does nothing until the page has come to life: press until it does.
  await expect(async () => {
    await page.keyboard.press("Control+k")
    await expect(search).toBeVisible({ timeout: 1000 })
  }).toPass()
  await search.getByRole("textbox").fill("TODAY")
  await expect(search.getByRole("option").first()).toBeVisible()
  await look("the search")
  await close()

  // Habits and goals, their forms and details.
  await page.goto("/habits")
  await page.waitForLoadState("networkidle")
  await button("+ Kebiasaan baru").click()
  await page.getByLabel("Sasaran").selectOption("amount")
  await page.getByLabel("Frekuensi").selectOption("weekdays")
  await look("a new habit")
  await page.reload()
  await page.waitForLoadState("networkidle")
  await button("Lari").click()
  await look("a habit")
  await page.goto("/goals")
  await page.waitForLoadState("networkidle")
  await button("+ Tujuan baru").click()
  await page.getByLabel("Kemajuan", { exact: true }).selectOption("numeric")
  await look("a new goal")
  await page.getByLabel("Kemajuan", { exact: true }).selectOption("tasks")
  await look("a goal of tasks")
  await page.reload()
  await page.waitForLoadState("networkidle")
  await button("Marathon").click()
  await look("a goal")

  // The timer, the dashboard's review, the chat.
  await page.goto("/timer")
  await page.waitForLoadState("networkidle")
  await button("Durasi dan target").click()
  await look("the lengths")
  await button("Mulai").click()
  await expect(button("Jeda")).toBeVisible()
  await page.goto("/dashboard")
  await page.waitForLoadState("networkidle")
  await look("a session under way")
  await button("Buat").click()
  await expect(page.getByText("Minggu ini", { exact: true })).toBeVisible()
  await look("the weekly review")
  await button("Buka asisten obrolan").click()
  await expect(page.getByText("Selamat datang di Asisten FocusFlow!")).toBeVisible()
  await look("the chat")

  // On a phone, with the menu open.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/today")
  await page.waitForLoadState("networkidle")
  await button("Menu").click()
  await look("the menu of a phone")
  await page.setViewportSize({ width: 1366, height: 900 })

  expect([...new Set(english)]).toEqual([])

  await page.goto("/settings")
  await page.waitForLoadState("networkidle")
  await page.getByLabel("Bahasa").selectOption("en")
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible()
  await page.goto("/today")
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect(page.getByRole("link", { name: "Upcoming" })).toBeVisible()
  await expect(button("Move TODAY")).toBeVisible()
})

test("the tab says which page it is, also after a click in the menu", async ({ page }) => {
  await signIn(page)
  await expect(page).toHaveTitle("Hari ini · FocusFlow")
  for (const name of ["Tugas", "Kebiasaan", "Tujuan"]) {
    await page.getByRole("navigation").getByRole("link", { name, exact: true }).click()
    await expect(page).toHaveTitle(`${name} · FocusFlow`)
  }
})
