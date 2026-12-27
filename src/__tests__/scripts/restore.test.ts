/**
 * @jest-environment node
 *
 * restore.sh, run for real against a stand-in for the `docker` command.
 *
 * The stand-in answers `docker ps`, keeps what `docker exec … psql` was sent, and
 * exits the way psql does: 0 after failed statements unless ON_ERROR_STOP is set,
 * then 3. That default is how a restore that changed nothing came to print
 * "Restore completed successfully".
 */
import { spawnSync } from "child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import { join } from "path"
import { gzipSync } from "zlib"

const FAKE_DOCKER = `#!/bin/bash
if [ "$1" = ps ]; then echo focusflow-postgres; exit 0; fi
cat > "$FAKE_DB/received"
if [ -n "$STATEMENTS_FAIL" ] && [[ "$*" == *ON_ERROR_STOP=1* ]]; then exit 3; fi
exit 0
`

const DUMP = `-- PostgreSQL database dump
CREATE TABLE public."Task" (id text);
COPY public."Task" (id) FROM stdin;
t1
\\.
-- PostgreSQL database dump complete
`

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "restore-"))
  mkdirSync(join(dir, "bin"))
  writeFileSync(join(dir, "bin", "docker"), FAKE_DOCKER, { mode: 0o755 })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function restore(backup: Buffer, env: Record<string, string> = {}, answer = "yes\n") {
  const file = join(dir, "backup.sql.gz")
  writeFileSync(file, backup)
  const run = spawnSync("bash", [join(process.cwd(), "restore.sh"), file], {
    input: answer,
    encoding: "utf8",
    env: { ...process.env, ...env, FAKE_DB: dir, PATH: `${join(dir, "bin")}:${process.env.PATH}` },
  })
  const sent = join(dir, "received")
  return {
    code: run.status,
    output: run.stdout + run.stderr,
    received: existsSync(sent) ? readFileSync(sent, "utf8") : null,
  }
}

it("replaces what is in the database, all of it or none of it", () => {
  const run = restore(gzipSync(DUMP))

  expect(run.code).toBe(0)
  expect(run.output).toContain("Restore completed successfully")
  // Emptied first: a dump only creates, so every statement fails on tables that
  // are already there. Same transaction, so a failure puts the old data back.
  expect(run.received).toMatch(/^BEGIN;\n/)
  expect(run.received).toContain(
    `\nDROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public;\n${DUMP}`,
  )
  expect(run.received).toMatch(/\nCOMMIT;\n$/)
})

it("reports a failure when the database rejects the backup", () => {
  const run = restore(gzipSync(DUMP), { STATEMENTS_FAIL: "1" })

  expect(run.code).not.toBe(0)
  expect(run.output).not.toContain("Restore completed successfully")
  expect(run.output).toContain("nothing was changed")
})

it("does not touch the database when the backup file is damaged", () => {
  // Cut short, as by a full disk or a broken copy. Piped straight in, everything
  // before the cut would be committed over the old data.
  const whole = gzipSync(DUMP.repeat(200))
  const run = restore(whole.subarray(0, whole.length - 20))

  expect(run.code).not.toBe(0)
  expect(run.received).toBeNull()
})

it("does not touch the database when the dump inside the file stopped halfway", () => {
  const run = restore(gzipSync(DUMP.slice(0, DUMP.indexOf("t1"))))

  expect(run.code).not.toBe(0)
  expect(run.received).toBeNull()
})

it("does not commit when the file stops being readable partway through", () => {
  // psql treats the end of its input as a normal end, whatever ended it.
  writeFileSync(
    join(dir, "bin", "gunzip"),
    `#!/bin/bash
if [ ! -e "$FAKE_DB/checked" ]; then touch "$FAKE_DB/checked"; exec gzip -dc "$2"; fi
gzip -dc "$2" | head -c 40
exit 1
`,
    { mode: 0o755 },
  )
  const run = restore(gzipSync(DUMP))

  expect(run.code).not.toBe(0)
  expect(run.received).toContain("DROP SCHEMA")
  expect(run.received).not.toContain("COMMIT")
})

it("does nothing without a yes", () => {
  const run = restore(gzipSync(DUMP), {}, "no\n")

  expect(run.received).toBeNull()
})
