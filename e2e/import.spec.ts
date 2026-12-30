import { test, expect, whole, type Browser, type Page } from "./support/test"
import { Pool } from "pg"
import { hashSync } from "bcryptjs"
import { E2E_DATABASE_URL, E2E_PASSWORD, closeDb, seed } from "./support/db"
import { signIn } from "./support/board"

/**
 * An export of one account, imported into another, comes out of that one the same. On a
 * real database: that it does is a matter of columns, keys and one transaction.
 */

const pool = new Pool({ connectionString: E2E_DATABASE_URL })
const sql = (text: string, values: unknown[] = []) => pool.query(text, values)

test.afterAll(async () => {
  await pool.end()
  await closeDb()
})

const OTHER = "other@focusflow.test"

/** An account with something of everything, and fields that are not what a new row has. */
async function fullAccount() {
  await seed(
    [
      { title: "Team meeting", order: 1, due: "2030-01-28", repeats: "weekly", tag: "work", list: "Work", goal: "Grow", estimateMin: 30, focused: true },
      { title: "Book the room", order: 2, stepOf: "Team meeting", status: "completed" },
      { title: "Send the agenda", order: 3, stepOf: "Team meeting", tag: "mail" },
      { title: "Rent, and; a \\ back", order: 4, due: "2030-01-31", repeats: "monthly" },
      { title: "Given up", order: 5, status: "wont-do" },
    ],
    { habit: "Read", savedView: "Urgent" },
  )
  const U = "e2e-user-1"
  await sql(`UPDATE "Task" SET description = E'two\\nlines', "startDate" = '2030-01-20', "isAllDay" = false, "estimatedPomos" = 3,
             priority = 'high', "priorityRank" = 3, postponed = 4 WHERE title = 'Team meeting'`)
  await sql(`UPDATE "Task" SET status = 'in-progress' WHERE title = 'Send the agenda'`)
  await sql(`UPDATE "RecurrenceRule" SET interval = 2, "byWeekday" = '{1,3}', until = '2031-01-01', count = 20, "completedCount" = 2
             WHERE id = 'e2e-team meeting-rule'`)
  await sql(`UPDATE "RecurrenceRule" SET "anchorMode" = 'completion' WHERE id LIKE 'e2e-rent%'`)
  await sql(`INSERT INTO "Reminder" (id, "userId", "taskId", "triggerAt", "dispatchedAt") VALUES
             ('m1', $1, 'e2e-team meeting', '2020-01-01 09:00', '2020-01-01 09:00:30'),
             ('m2', $1, 'e2e-team meeting', '2020-02-01 09:00', NULL),
             ('m3', $1, 'e2e-team meeting', '2090-01-01 09:00', NULL)`, [U])
  await sql(`UPDATE "Reminder" SET "snoozedFrom" = '2089-12-31 09:00' WHERE id = 'm3'`)
  await sql(`UPDATE "List" SET color = 'danger', "order" = 7`)
  await sql(`UPDATE "Tag" SET color = 'success' WHERE name = 'work'`)
  await sql(`UPDATE "Goal" SET description = 'more', icon = 'x', color = 'warning', "progressType" = 'numeric', "targetValue" = 12,
             "currentValue" = 3.5, unit = 'books', "targetDate" = '2030-12-31', status = 'achieved', "order" = 2`)
  await sql(`UPDATE "Habit" SET icon = 'b', color = 'success', "frequencyType" = 'weekly', weekdays = '{2,4}', "weeklyTarget" = 3,
             "goalType" = 'amount', "targetAmount" = 20, unit = 'pages', archived = true, "order" = 4`)
  await sql(`INSERT INTO "HabitCheckIn" (id, "habitId", date, amount) VALUES
             ('c1', 'e2e-habit-read', '2026-12-01', 20), ('c2', 'e2e-habit-read', '2026-12-02', 7.5)`)
  await sql(`INSERT INTO "FocusSession" (id, "userId", type, duration, status, "startTime", "endTime") VALUES
             ('f1', $1, 'short-break', 300, 'completed', '2026-12-01 09:00', '2026-12-01 09:05'),
             ('f2', $1, 'long-break', 900, 'cancelled', '2026-12-01 10:00', '2026-12-01 10:01')`, [U])
  await sql(`UPDATE "SavedFilter" SET query = 'priority=high&list=e2e-list-work&tags=e2e-tag-work%2Ce2e-tag-mail', "order" = 3`)
}

async function otherAccount() {
  await sql(`INSERT INTO "User" (id, email, name, password, "updatedAt") VALUES ('other', $1, 'Other', $2, now())`,
    [OTHER, hashSync(E2E_PASSWORD, 10)])
}

async function signInAsOther(browser: Browser): Promise<Page> {
  const page = whole(await (await browser.newContext()).newPage())
  await page.goto("/auth/signin")
  await page.locator("input[type=email], input[name=email]").fill(OTHER)
  await page.locator("input[type=password]").fill(E2E_PASSWORD)
  await page.locator("button[type=submit]").click()
  await page.waitForURL("**/today")
  return page
}

const exportOf = async (page: Page) => (await page.request.get("/api/export")).json()
const importInto = async (page: Page, data: unknown) => {
  const res = await page.request.post("/api/import", { data: data as object })
  return { status: res.status(), ...(await res.json()) }
}

/** An export with names where it has ids, and without what is another in every account. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withoutIds(data: any) {
  const names = new Map<string, string>()
  for (const row of [...data.lists, ...data.tags, ...data.goals, ...data.habits, ...data.tasks, ...data.savedFilters]) {
    names.set(row.id, row.name ?? row.title)
  }
  const strip = (value: unknown, key = ""): unknown => {
    if (["id", "userId", "updatedAt", "recurrenceId", "habitId"].includes(key)) return undefined
    if (Array.isArray(value)) return value.map((v) => strip(v)).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, strip(v, k)]).filter(([, v]) => v !== undefined))
    }
    if (typeof value !== "string") return value
    if (key === "query") return [...names].reduce((q, [id, name]) => q.replaceAll(encodeURIComponent(id), name), value)
    return names.has(value) && /Id$/.test(key) ? names.get(value) : value
  }
  const { user: _, exportedAt: __, ...rest } = data
  return strip(rest) as Record<string, unknown>
}

test("an account comes out of the import as it went into the export", async ({ page, browser }) => {
  await fullAccount()
  await otherAccount()
  await signIn(page)
  const original = await exportOf(page)
  const other = await signInAsOther(browser)

  const first = await importInto(other, original)
  expect(first).toMatchObject({
    status: 200, unreadable: 0,
    added: { lists: 1, tags: 2, tasks: 5, habits: 1, goals: 1, focusSessions: 3, savedFilters: 1 },
  })

  const copy = await exportOf(other)
  // But for the one reminder that was over and had not rung: it has had its turn now.
  const expected = withoutIds(original)
  const missed = (copy.tasks as { reminders: { triggerAt: string; dispatchedAt: string | null }[] }[])
    .flatMap((t) => t.reminders)
    .find((r) => r.triggerAt.startsWith("2020-02-01"))!
  expect(Date.now() - new Date(missed.dispatchedAt!).getTime()).toBeLessThan(60_000)
  const due = (expected.tasks as { reminders: { triggerAt: string; dispatchedAt: string | null }[] }[])
    .flatMap((t) => t.reminders)
    .find((r) => r.triggerAt.startsWith("2020-02-01"))!
  due.dispatchedAt = missed.dispatchedAt
  expect(withoutIds(copy)).toEqual(expected)
  // Every id is new.
  const ids = (data: unknown) => [...JSON.stringify(data).matchAll(/"id":"([^"]+)"/g)].map((m) => m[1])
  expect(ids(copy.tasks).filter((id) => ids(original).includes(id))).toEqual([])

  // Neither the same file again, nor the copy of it, nor into where it came from, adds anything.
  for (const [into, data] of [[other, original], [other, copy], [page, original], [page, copy]] as const) {
    const again = await importInto(into, data)
    expect(again.added).toEqual({ lists: 0, tags: 0, tasks: 0, habits: 0, goals: 0, focusSessions: 0, savedFilters: 0 })
    expect(again.already).toEqual(first.added)
  }
  expect(withoutIds(await exportOf(other))).toEqual(withoutIds(copy))
})

test("the same file sent twice at once is added once", async ({ page, browser }) => {
  await fullAccount()
  await otherAccount()
  await signIn(page)
  const original = await exportOf(page)
  const other = await signInAsOther(browser)
  const results = await Promise.all([importInto(other, original), importInto(other, original)])
  expect(results.map((r) => r.added.tasks).sort()).toEqual([0, 5])
  expect((await exportOf(other)).counts.tasks).toBe(5)
})

test("when a part cannot be written, nothing is", async ({ page, browser }) => {
  await fullAccount()
  await otherAccount()
  await signIn(page)
  const original = await exportOf(page)
  const other = await signInAsOther(browser)
  await sql(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''no''; END'`)
  await sql(`CREATE TRIGGER refuse BEFORE INSERT ON "SavedFilter" FOR EACH ROW EXECUTE FUNCTION refuse()`) // the last to be written
  try {
    expect(await importInto(other, original)).toEqual({ status: 500, error: "The import failed. Nothing was added." })
    const { counts } = await exportOf(other)
    expect(Object.values(counts)).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect((await sql(`SELECT count(*)::int AS n FROM "RecurrenceRule" WHERE "userId" = 'other'`)).rows[0].n).toBe(0)
  } finally {
    await sql(`DROP TRIGGER refuse ON "SavedFilter"`)
    await sql(`DROP FUNCTION refuse`)
  }
})

test("the card shows what is in a file, and adds it", async ({ page, browser }) => {
  await fullAccount()
  await otherAccount()
  await signIn(page)
  const original = await exportOf(page)
  const other = await signInAsOther(browser)
  await other.goto("/settings")
  const file = { name: "export.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(original)) }
  // The page may not have come to life yet.
  await expect(async () => {
    await other.getByLabel("Export file").setInputFiles(file)
    await expect(other.getByText("In this file: 5 tasks, 1 list, 2 tags, 1 habit, 1 goal, 3 focus sessions, 1 saved view.")).toBeVisible({ timeout: 1000 })
  }).toPass()
  await other.getByRole("button", { name: "Add to this account" }).click()
  await expect(other.getByRole("status").filter({ hasText: "Added" })).toHaveText("Added 5 tasks, 1 list, 2 tags, 1 habit, 1 goal, 3 focus sessions, 1 saved view.")
  await other.goto("/tasks")
  await expect(other.getByRole("button", { name: "Rent, and; a \\ back", exact: true })).toBeVisible()
  await other.getByRole("button", { name: "Show 1 that can't start yet" }).click()
  await expect(other.getByRole("button", { name: "Team meeting", exact: true })).toBeVisible()
})

// Last: what it leaves behind is slow to clear away.
test("thousands of rows go in", async ({ page }) => {
  test.setTimeout(180_000)
  await seed([])
  await signIn(page)
  const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString()
  const tasks = Array.from({ length: 20_000 }, (_, i) => ({
    id: `t${i}`, title: `Task ${i}`, createdAt: at(i), dueDate: at(i), tags: [{ id: "g", name: "many" }],
    parentTaskId: i % 4 ? `t${i - (i % 4)}` : null, reminders: [{ triggerAt: at(i) }],
    recurrence: i % 4 ? null : { freq: "daily" },
  }))
  const habits = [{ id: "h", name: "Daily", createdAt: at(0), checkIns: Array.from({ length: 5000 }, (_, i) => ({ date: new Date(Date.UTC(2000, 0, 1 + i)).toISOString(), amount: 1 })) }]
  const focusSessions = Array.from({ length: 10_000 }, (_, i) => ({ type: "pomodoro", status: "completed", duration: 1500, startTime: at(i), endTime: at(i + 25), taskId: `t${i}` }))
  const data = { formatVersion: 1, tasks, habits, focusSessions }
  console.log(`file: ${(JSON.stringify(data).length / 1024 / 1024).toFixed(1)} MB`)

  let from = Date.now()
  const first = await importInto(page, data)
  console.log(`import: ${Date.now() - from} ms`)
  expect(first).toMatchObject({ status: 200, unreadable: 0, added: { tasks: 20_000, habits: 1, focusSessions: 10_000 } })
  from = Date.now()
  expect((await importInto(page, data)).added.tasks).toBe(0)
  console.log(`again: ${Date.now() - from} ms`)

  const tooBig = await page.request.post("/api/import", { data: `"${"x".repeat(21 * 1024 * 1024)}"`, headers: { "Content-Type": "application/json" } })
  expect([tooBig.status(), await tooBig.json()]).toEqual([413, { error: "The file is larger than 20 MB." }])
  // Sessions first: taking away a task looks through all of them for its own.
  await sql(`DELETE FROM "FocusSession"`)
})
