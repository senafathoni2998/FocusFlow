import { Pool } from "pg"
import { hashSync } from "bcryptjs"

/**
 * Direct database access for E2E setup and assertions.
 *
 * Asserting through the UI alone would not prove this fix: the board can render
 * the right order while the persisted `order` values collide, which is exactly
 * the failure mode being tested. The assertions read the column back.
 */

export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ??
  "postgresql://focusflow:focusflow@localhost:5432/focusflow_e2e"

export const E2E_EMAIL = "e2e@focusflow.test"
export const E2E_PASSWORD = "e2e-password-123"
const E2E_USER_ID = "e2e-user-1"

let pool: Pool | null = null
function db(): Pool {
  pool ??= new Pool({ connectionString: E2E_DATABASE_URL })
  return pool
}

/** As if nothing had happened to the tasks for a long time. */
export async function untouched() {
  for (const table of ["Task", "Reminder"]) await db().query(`UPDATE "${table}" SET "updatedAt" = '2026-01-01'`)
}

/** As it could be done once, also with what is under it. */
export async function putUnder(id: string, parentId: string) {
  await db().query('UPDATE "Task" SET "parentTaskId" = $2 WHERE id = $1', [id, parentId])
}

export async function closeDb() {
  await pool?.end()
  pool = null
}

/** A todo column, top to bottom, as `[title, order]`. */
export async function readColumn(status = "todo"): Promise<[string, number][]> {
  const { rows } = await db().query(
    'SELECT title, "order" FROM "Task" WHERE status = $1 ORDER BY "order" ASC, "createdAt" DESC',
    [status],
  )
  return rows.map((r) => [r.title as string, r.order as number])
}

/** Every reminder, as "YYYY-MM-DD HH:MM" in UTC — what the dispatcher compares against. */
export async function readReminders(): Promise<string[]> {
  // Formatted by Postgres: node-pg would read a zone-less column in this
  // machine's zone, which is the very mistake these tests are about.
  const { rows } = await db().query(
    `SELECT to_char("triggerAt", 'YYYY-MM-DD HH24:MI') AS at FROM "Reminder" ORDER BY "triggerAt"`,
  )
  return rows.map((r) => r.at as string)
}

/** Where a repeating task stands: its status, next date, and occurrences done. */
export async function readSeries(title: string) {
  const { rows } = await db().query(
    `SELECT t.status, to_char(t."dueDate", 'YYYY-MM-DD') AS due, r."completedCount" AS done
       FROM "Task" t JOIN "RecurrenceRule" r ON r.id = t."recurrenceId" WHERE t.title = $1`,
    [title],
  )
  return rows[0] as { status: string; due: string; done: number }
}

/** The day a task is on, or null. */
export async function readDue(title: string): Promise<string | null> {
  const { rows } = await db().query(`SELECT to_char("dueDate", 'YYYY-MM-DD') AS due FROM "Task" WHERE title = $1`, [title])
  return rows[0].due
}

/** What was counted for a habit, the last day first. */
export async function readAmounts(habit: string): Promise<number[]> {
  const { rows } = await db().query(
    `SELECT c.amount FROM "HabitCheckIn" c JOIN "Habit" h ON h.id = c."habitId" WHERE h.name = $1 ORDER BY c.date DESC`,
    [habit],
  )
  return rows.map((r) => r.amount as number)
}

/** A reminder that is due now, for a task that is already there. */
export async function remindNow(title: string) {
  await db().query(
    `INSERT INTO "Reminder" (id, "userId", "taskId", "triggerAt")
     SELECT 'e2e-reminder-now', "userId", id, now() at time zone 'utc' FROM "Task" WHERE title = $1`,
    [title],
  )
}

/** Every focus session, oldest first: "pomodoro completed 25 min". */
export async function readFocusSessions(): Promise<string[]> {
  const { rows } = await db().query(
    `SELECT concat_ws(' ', type, status,
              floor(extract(epoch FROM "endTime" - "startTime") / 60)::int || ' min') AS line
     FROM "FocusSession" ORDER BY "createdAt"`,
  )
  return rows.map((r) => r.line as string)
}

/** Let time pass for the sessions under way: `interval` as Postgres reads it. */
export async function ageFocusSessions(interval: string) {
  await db().query(
    `UPDATE "FocusSession" SET "startTime" = "startTime" - $1::interval WHERE status = 'running'`,
    [interval],
  )
}

/** A task and its steps with every column but `updatedAt`, and all that hangs on them. */
export async function everythingOf(title: string) {
  const { rows } = await db().query(
    `SELECT to_jsonb(t) - 'updatedAt' AS task,
            (SELECT to_jsonb(r) - 'updatedAt' FROM "RecurrenceRule" r WHERE r.id = t."recurrenceId") AS rule,
            (SELECT jsonb_agg(to_jsonb(m) - 'updatedAt') FROM "Reminder" m WHERE m."taskId" = t.id) AS reminders,
            (SELECT jsonb_agg(g."tagId") FROM "TaskTag" g WHERE g."taskId" = t.id) AS tags,
            (SELECT jsonb_agg(f.id) FROM "FocusSession" f WHERE f."taskId" = t.id) AS sessions
       FROM "Task" t LEFT JOIN "Task" p ON p.id = t."parentTaskId"
      WHERE t.title = $1 OR p.title = $1 ORDER BY t."order"`,
    [title],
  )
  return rows
}

export interface SeedTask {
  title: string
  order: number
  status?: string
  /** "YYYY-MM-DD" */
  due?: string
  repeats?: "daily" | "weekly" | "monthly"
  /** "YYYY-MM-DD HH:MM" in UTC. */
  reminder?: string
  /** Names. Each is created with the first task that mentions it. */
  list?: string
  goal?: string
  tag?: string
  estimateMin?: number
  /** The title of a task seeded before it. */
  stepOf?: string
  /** One finished session of it. */
  focused?: boolean
}

/**
 * Wipe and reseed. `orders` is applied verbatim so a test can start from a state
 * that would take many drags to reach naturally — notably an exhausted gap.
 *
 * Everything was last changed an hour ago, so that whatever a test finds in
 * /sync is there because of something the test did.
 */
export async function seed(tasks: SeedTask[], also: { habit?: string; savedView?: string } = {}) {
  const c = db()
  await c.query('DELETE FROM "TaskTag"')
  await c.query('DELETE FROM "Task"')
  await c.query('DELETE FROM "User"')
  await c.query(
    `INSERT INTO "User" (id, email, name, password, "createdAt", "updatedAt")
     VALUES ($1, $2, 'E2E', $3, now(), now())`,
    [E2E_USER_ID, E2E_EMAIL, hashSync(E2E_PASSWORD, 10)],
  )
  // In UTC, as the app writes it: these columns name no zone, and a bare now()
  // is this database's own wall clock.
  const AN_HOUR_AGO = "now() at time zone 'utc' - interval '1 hour'"
  const named = async (table: "List" | "Goal" | "Tag" | "Habit", name: string) => {
    const id = `e2e-${table}-${name}`.toLowerCase()
    await c.query(
      `INSERT INTO "${table}" (id, "userId", ${table === "Goal" ? "title" : "name"}, "updatedAt")
       VALUES ($1, $2, $3, ${AN_HOUR_AGO}) ON CONFLICT DO NOTHING`,
      [id, E2E_USER_ID, name],
    )
    return id
  }
  if (also.habit) await named("Habit", also.habit)
  if (also.savedView) {
    await c.query(
      `INSERT INTO "SavedFilter" (id, "userId", name, query, "updatedAt")
       VALUES ('e2e-view', $1, $2, 'priority=high', ${AN_HOUR_AGO})`,
      [E2E_USER_ID, also.savedView],
    )
  }
  for (const [i, t] of tasks.entries()) {
    const id = `e2e-${t.title.toLowerCase()}`
    if (t.repeats) {
      await c.query(
        `INSERT INTO "RecurrenceRule" (id, "userId", freq, "anchorDate", "updatedAt") VALUES ($1, $2, $3, $4, now())`,
        [`${id}-rule`, E2E_USER_ID, t.repeats, t.due],
      )
    }
    const status = t.status ?? "todo"
    await c.query(
      `INSERT INTO "Task" (id, title, status, priority, "priorityRank", "isAllDay", "order", "userId", "createdAt", "updatedAt",
                           "dueDate", "recurrenceId", "completedAt", "listId", "goalId", "timeEstimateMin", "parentTaskId")
       VALUES ($1, $2, $6, 'medium', 2, true, $3, $4, now() - ($5 || ' seconds')::interval, ${AN_HOUR_AGO},
               $7, $8, CASE WHEN $6 = 'completed' THEN now() END, $9, $10, $11, $12)`,
      [
        id, t.title, t.order, E2E_USER_ID, String(tasks.length - i),
        status, t.due ?? null, t.repeats ? `${id}-rule` : null,
        t.list ? await named("List", t.list) : null,
        t.goal ? await named("Goal", t.goal) : null,
        t.estimateMin ?? null,
        t.stepOf ? `e2e-${t.stepOf.toLowerCase()}` : null,
      ],
    )
    if (t.tag) {
      await c.query(`INSERT INTO "TaskTag" ("taskId", "tagId") VALUES ($1, $2)`, [id, await named("Tag", t.tag)])
    }
    if (t.focused) {
      await c.query(
        `INSERT INTO "FocusSession" (id, "userId", "taskId", duration, "startTime", "endTime")
         VALUES ($1, $2, $3, 1500, now() - interval '1 day', now() - interval '1 day' + interval '25 minutes')`,
        [`${id}-session`, E2E_USER_ID, id],
      )
    }
    if (t.reminder) {
      await c.query(
        `INSERT INTO "Reminder" (id, "userId", "taskId", "triggerAt") VALUES ($1, $2, $3, $4)`,
        [`${id}-reminder`, E2E_USER_ID, id, t.reminder],
      )
    }
  }
}

/** Have the database fail on every task, as after half a migration, for as long as `run` takes. */
export async function withoutTasks(run: () => Promise<void>) {
  await db().query('ALTER TABLE "Task" RENAME TO "TaskAway"')
  try {
    await run()
  } finally {
    await db().query('ALTER TABLE "TaskAway" RENAME TO "Task"')
  }
}
