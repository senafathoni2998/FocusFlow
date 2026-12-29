import { test, expect } from "@playwright/test"
import { Pool } from "pg"
import { E2E_DATABASE_URL, closeDb, seed } from "./support/db"
import { signIn } from "./support/board"

const pool = new Pool({ connectionString: E2E_DATABASE_URL })
const notes = (title: string, text: string) => pool.query(`UPDATE "Task" SET description = $2 WHERE title = $1`, [title, text])

test.afterAll(async () => {
  await pool.end()
  await closeDb()
})

test("a calendar app reads the tasks with a date by the link, until it is stopped", async ({ page, request }) => {
  await seed([
    { title: "Team meeting", order: 1, due: "2030-01-28", repeats: "weekly", list: "Work" },
    { title: "Book the room", order: 2, stepOf: "Team meeting" },
    { title: "Rent, and; a \\ back", order: 3, due: "2030-01-31", repeats: "monthly" },
    { title: "Paid", order: 4, due: "2030-01-31", status: "completed" },
  ])
  await notes("Team meeting", "nobody else's business")
  await signIn(page)
  await page.goto("/settings")
  const field = page.getByRole("textbox", { name: "Calendar link" })
  await expect(async () => {
    await page.getByRole("button", { name: "Make a link" }).click({ timeout: 1000 })
    await expect(field).toBeVisible({ timeout: 2000 })
  }).toPass()
  const link = await field.inputValue()
  expect(link).toMatch(new RegExp(`^${new URL(page.url()).origin}/api/calendar/[\\w-]{43}\\.ics$`))

  const res = await request.get(link) // no session
  expect(res.status()).toBe(200)
  expect(res.headers()["content-type"]).toBe("text/calendar; charset=utf-8")
  expect(res.headers()["cache-control"]).toBe("private, max-age=900")
  const ics = await res.text()
  expect(ics).toContain("SUMMARY:Team meeting\r\n")
  expect(ics).toContain("SUMMARY:Rent\\, and\\; a \\\\ back\r\n")
  expect(ics).toContain("RRULE:FREQ=WEEKLY\r\n")
  expect(ics).toContain("RRULE:FREQ=MONTHLY;BYMONTHDAY=-1\r\n")
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  expect(ics).not.toContain("business")
  expect(ics).not.toContain("Book the room")

  await page.getByRole("button", { name: "New link" }).click()
  await expect(field).not.toHaveValue(link)
  const next = await field.inputValue()
  const old = await request.get(link)
  expect([old.status(), await old.text()]).toEqual([404, ""])
  expect((await request.get(next)).status()).toBe(200)

  await page.reload()
  await expect(field).toHaveValue(next)
  await page.getByRole("button", { name: "Stop" }).click()
  await expect(page.getByRole("button", { name: "Make a link" })).toBeVisible()
  expect((await request.get(next)).status()).toBe(404)
})
