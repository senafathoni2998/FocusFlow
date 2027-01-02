import { Pool } from "pg"

export const DATABASE_URL =
  process.env.E2E_DEMO_DATABASE_URL ?? "postgresql://focusflow:focusflow@localhost:5432/focusflow_e2e_demo"

const pool = new Pool({ connectionString: DATABASE_URL })
export const query = async <T>(text: string, values: unknown[] = []) => (await pool.query(text, values)).rows as T[]
export const closeDb = () => pool.end()

/** How many rows there are in each table. Those without any are left out. */
export async function rows(): Promise<Record<string, number>> {
  const tables = await query<{ name: string }>(
    `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  )
  const counted = await Promise.all(
    tables.map(async ({ name }) => [name, (await query<{ n: number }>(`SELECT count(*)::int AS n FROM "${name}"`))[0].n] as const),
  )
  return Object.fromEntries(counted.filter(([, n]) => n > 0))
}
