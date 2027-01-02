import { randomUUID } from "crypto"
import { type APIRequestContext, type Page } from "@playwright/test"
import { expect, test as base, whole } from "../e2e/support/test"
import { closeDb, query, rows } from "./db"

// Everybody is somebody else, or the eleventh is turned away. To the server they all come from
// Cloudflare, and it only believes that one on who they are.
const visitor = () => ({ "x-forwarded-for": "172.70.1.1", "cf-connecting-ip": randomUUID() })
const test = base.extend({
  extraHTTPHeaders: async ({}, use) => use(visitor()),
})

test.beforeEach(() => query(`DELETE FROM "User"`))
test.afterAll(() => closeDb())

async function start(page: Page) {
  await page.goto("/")
  await page.getByRole("button", { name: /^(Try the demo|Coba demo)$/ }).click()
  await page.waitForURL("**/today")
}
const mine = async ({ request }: Page) => (await request.get("/api/export")).json()

/** Starts one as the button does, and without it. */
async function startBare(request: APIRequestContext, headers = {}) {
  const { csrfToken } = await (await request.get("/api/auth/csrf")).json()
  await request.post("/api/auth/callback/demo", { form: { csrfToken }, headers, maxRedirects: 0 })
  return (await (await request.get("/api/auth/session")).json())?.user as { email: string } | undefined
}

for (const { locale, seen, bar, settings } of [
  {
    locale: "en-US",
    bar: /This is a demo with sample data\. Everything in it is deleted at \d+:\d\d (AM|PM)\./,
    settings: ["Appearance", "Focus timer", "Deleted tasks", "Your data"],
    seen: {
      "/today": ["Overdue 2", "Return the library books", "Today 5", "Call the dentist", "Drink water"],
      "/upcoming": ["Kick-off for the booking flow", "Prepare the user interviews"],
      "/tasks": ["Rewrite the About page", "Side project", "High priority this week"],
      "/habits": ["Drink water", "Stretch"],
      "/goals": ["Run 500 km", "Launch the portfolio site"],
      "/timer": ["Write the case study"],
      "/dashboard": ["Welcome back, Alex!", "Put off 3 times"],
    },
  },
  {
    locale: "id-ID",
    bar: /Ini demo dengan data contoh\. Semuanya dihapus pukul \d\d\.\d\d\./,
    settings: ["Tampilan", "Timer fokus", "Tugas yang dihapus", "Datamu"],
    seen: {
      "/today": ["Kembalikan buku perpustakaan", "Telepon dokter gigi", "Minum air"],
      "/upcoming": ["Rapat awal alur pemesanan", "Siapkan wawancara pengguna"],
      "/tasks": ["Tulis ulang halaman Tentang", "Proyek sampingan", "Prioritas tinggi pekan ini"],
      "/habits": ["Minum air", "Peregangan"],
      "/goals": ["Lari sejauh 500 km", "Terbitkan situs portofolio"],
      "/timer": ["Tulis studi kasus"],
      "/dashboard": ["Alex", "Ditunda 3 kali"],
    },
  },
]) {
  test.describe(locale, () => {
    test.use({ locale, timezoneId: "Asia/Jakarta" })

    test("one click, and there is something on every page", async ({ page }) => {
      const wrong: string[] = []
      page.on("pageerror", (error) => wrong.push(String(error)))
      page.on("console", (message) => message.type() === "error" && wrong.push(message.text()))
      await start(page)
      for (const [path, texts] of Object.entries(seen)) {
        await page.goto(path)
        await expect(page.getByText(bar)).toBeVisible()
        for (const text of texts) {
          const there = expect(page.locator("main").getByText(text).first(), `${path}: ${text}`)
          await (path === "/timer" ? there.toBeAttached() : there.toBeVisible()) // one to choose, there
        }
        await expect(page.getByText(/not configured|belum dikonfigurasi/)).toHaveCount(0)
      }
      await page.goto("/settings")
      await expect(page.locator("main").locator("h2, legend")).toHaveText(settings)
      expect(wrong).toEqual([])
    })
  })
}

test("it is the app itself: what is added is there, and what is finished is done", async ({ page }) => {
  await start(page)
  await page.getByLabel("Quick add a task").fill("Water the cactus today 5m")
  await page.keyboard.press("Enter")
  const finish = page.getByRole("button", { name: "Finish Water the cactus" })
  await expect(finish).toBeVisible()
  await page.reload()
  await finish.click()
  await expect
    .poll(async () => (await mine(page)).tasks.find((t: { title: string }) => t.title === "Water the cactus")?.status)
    .toBe("completed")
})

test("what a page has no part in arrives, though Next.js sends it on without its size", async ({ page }) => {
  await start(page)
  await page.goto("/tasks?priority=high")
  const sent = page.waitForRequest((request) => request.method() === "POST" && !!request.postData()?.includes("What matters"))
  await page.getByRole("button", { name: "Save current view" }).click()
  await page.getByLabel("Saved view name").fill("What matters")
  await page.keyboard.press("Enter")
  const real = await sent
  const { "next-action": id, "content-type": type } = real.headers()
  // The way it goes when something is saved while the next page is there already.
  await page.request.post("/habits", { headers: { "next-action": id, "content-type": type }, data: real.postData()!.replace("What matters", "What is late") })
  const views = (await mine(page)).savedFilters.map((view: { name: string }) => view.name)
  expect(views).toEqual(expect.arrayContaining(["What matters", "What is late"]))
})

test("two visitors do not meet", async ({ page, browser }) => {
  const other = whole(await (await browser.newContext({ extraHTTPHeaders: visitor() })).newPage())
  await Promise.all([start(page), start(other)])
  const [one, two] = await Promise.all([mine(page), mine(other)])
  const ids = (of: { tasks: { id: string }[] }) => of.tasks.map((task) => task.id)
  expect(ids(one)).toHaveLength(ids(two).length)
  expect(ids(one).filter((id) => ids(two).includes(id))).toEqual([])

  const panel = page.getByRole("complementary", { name: "Task details" })
  await page.goto(`/today?task=${ids(one)[0]}`)
  await expect(panel.getByLabel("Title")).toBeVisible()
  await page.goto(`/today?task=${ids(two)[0]}`)
  await expect(panel.getByText("This task is gone.")).toBeVisible()
  await expect(panel.getByLabel("Title")).toHaveCount(0)
  await other.context().close()
})

test("ending it deletes all of it, and the way back is closed", async ({ page }) => {
  await start(page)
  expect(Object.values(await rows()).reduce((a, b) => a + b)).toBeGreaterThan(500)
  const cookies = await page.context().cookies()
  await page.getByRole("button", { name: "End demo" }).click()
  await expect(page.getByRole("button", { name: "Try the demo" })).toBeVisible()
  expect(await rows()).toEqual({})

  await page.context().addCookies(cookies) // somebody kept them
  expect((await page.request.get("/api/export")).status()).toBe(401)
  await page.goto("/tasks")
  await expect(page.getByRole("button", { name: "Try the demo" })).toBeVisible()
})

test("the menu ends it as well", async ({ page }) => {
  await start(page)
  await page.getByRole("button", { name: "Sign Out" }).click()
  await expect(page.getByRole("button", { name: "Try the demo" })).toBeVisible()
  expect(await rows()).toEqual({})
})

test("a page that is still open when it is over leaves by itself", async ({ page }) => {
  await page.clock.install()
  await start(page)
  await page.waitForLoadState("networkidle") // it counts from when it has come to life
  await page.clock.fastForward("02:59:00")
  expect(new URL(page.url()).pathname).toBe("/today")
  const left = page.waitForRequest((request) => request.isNavigationRequest() && new URL(request.url()).pathname === "/")
  await page.clock.fastForward("00:01:00")
  await left
})

test("the next one clears away what is over, and the oldest of too many", async ({ page }) => {
  const add = (id: string, minutes: number) =>
    query(
      `INSERT INTO "User" (id, email, password, "createdAt", "updatedAt")
       VALUES ($1, $1 || '@demo.invalid', '!', (now() AT TIME ZONE 'utc') - $2 * interval '1 minute', now())`,
      [id, minutes],
    )
  await add("over", 181)
  for (let i = 0; i < 60; i++) await add(`live-${i}`, i)
  await start(page)
  const left = (await query<{ id: string }>(`SELECT id FROM "User" WHERE id LIKE 'live-%' OR id = 'over'`)).map((row) => row.id)
  expect(left).toHaveLength(59)
  expect(left).not.toContain("over")
  expect(left).not.toContain("live-59")
})

test("no door is open that is not meant to be", async ({ page, playwright, baseURL }) => {
  await start(page)
  const { request } = page
  const [{ id, email }] = await query<{ id: string; email: string }>(`SELECT id, email FROM "User"`)
  const post = async (path: string, data: unknown = {}) => (await request.post(path, { data })).status()

  // What needs a model, a password, or takes in a file.
  const [task] = (await mine(page)).tasks
  for (const [path, data] of [
    ["chat", { message: "What is due today?" }],
    ["ai/quick-add", { text: "call mum next friday" }],
    ["ai/subtasks", { taskId: task.id }],
    ["ai/task-edit", { taskId: task.id, instruction: "make it urgent" }],
  ] as const) expect((await (await request.post(`/api/${path}`, { data })).json()).error, path).toBe("AI service not configured")
  expect(await post("/api/import", await mine(page))).toBe(403)
  expect(await post("/api/auth/signup", { email: "me@example.com", password: "a-password" })).toBe(403)
  expect(await post("/api/v1/auth/register", { email: "me@example.com", password: "a-password" })).toBe(403)
  for (const password of ["!", "password", email]) {
    expect(await post("/api/sign-out-others", { password })).toBe(401)
    expect(await post("/api/v1/auth/login", { email, password })).toBe(401)
  }
  expect(await post("/api/cron/reminders")).toBe(401)

  // The API of the phone takes no cookie.
  for (const path of ["tasks", "habits", "goals", "lists", "tags", "sync", "sessions", "analytics", "auth/me"])
    expect((await request.get(`/api/v1/${path}`)).status(), path).toBe(401)

  // None of that changed anything, or made an account that is no demo.
  expect(await query(`SELECT id, "calendarToken" FROM "User"`)).toEqual([{ id, calendarToken: null }])

  await page.goto("/auth/signup")
  expect(new URL(page.url()).pathname).toBe("/today") // signed in already
  const stranger = await playwright.request.newContext({ baseURL })
  for (const path of ["/auth/signin", "/auth/signup", "/today"]) {
    const answer = await stranger.get(path)
    expect(new URL(answer.url()).pathname).toBe("/")
    expect(await answer.text()).toContain('<meta name="robots" content="noindex"/>')
  }
  await stranger.dispose()
})

test("whoever goes around the button is counted too, also under a new name each time", async ({ playwright, baseURL }) => {
  const one = visitor()
  for (const from of [() => one, () => ({ ...visitor(), "x-forwarded-for": "198.51.100.4" })]) {
    const started: boolean[] = []
    for (let i = 0; i < 12; i++) {
      const request = await playwright.request.newContext({ baseURL })
      started.push(!!(await startBare(request, from())))
      await request.dispose()
    }
    expect(started).toEqual([...Array(10).fill(true), false, false])
  }
})

test("no address is a way around that: what a page sends is run under any of them", async ({ page }) => {
  await start(page)
  await page.waitForLoadState("networkidle")
  const sent = page.waitForRequest((request) => request.method() === "POST" && !!request.postData()?.includes("The real one"))
  await page.getByLabel("Quick add a task").fill("The real one")
  await page.keyboard.press("Enter")
  const real = await sent
  const id = real.headers()["next-action"]
  const long = "x".repeat(20_000)

  const field = (name: string, value: string) => `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
  const ways = [
    { headers: { "next-action": id, "content-type": real.headers()["content-type"] }, data: real.postData()!.replace("The real one", long) },
    // As a form does without JavaScript: without the header, and with the arguments in it.
    {
      headers: { "content-type": "multipart/form-data; boundary=b" },
      data: field("$ACTION_REF_1", "") + field("$ACTION_1:0", JSON.stringify({ id, bound: "$@1" })) + field("$ACTION_1:1", JSON.stringify([{ title: long }])) + "--b--\r\n",
    },
  ]
  for (const path of ["/today", "/nowhere", "/apiary", "/api/nowhere", "/favicon.ico"])
    for (const way of ways) expect((await page.request.post(path, way)).status(), path).toBe(413)
  const titles = (await mine(page)).tasks.map((task: { title: string }) => task.title)
  expect(titles).toContain("The real one")
  expect(titles).not.toContain(long)
})

test("what one demo may change has an end, and so has its size", async ({ playwright, baseURL }) => {
  const request = await playwright.request.newContext({ baseURL })
  expect((await startBare(request, visitor()))?.email).toMatch(/@demo\.invalid$/)
  const send = async (bytes: number) =>
    (await request.post("/today", { data: "x".repeat(bytes), headers: { "content-type": "text/plain", "next-action": "0".repeat(42) } })).status()
  expect(await send(11_000)).toBe(413)
  const before = await Promise.all(Array.from({ length: 20 }, () => send(10)))
  expect(before).not.toContain(429)
  for (let i = 0; i < 49; i++) await Promise.all(Array.from({ length: 20 }, () => send(10)))
  expect(await send(10)).toBe(429)
  expect((await request.get("/today")).status()).toBe(200) // it can still be looked at

  const { csrfToken } = await (await request.get("/api/auth/csrf")).json() // and ended
  await request.post("/api/auth/signout", { form: { csrfToken }, maxRedirects: 0 })
  expect(await rows()).toEqual({})
  await request.dispose()
})
