/**
 * @jest-environment node
 *
 * docker-compose.prod.yml against the instructions for using it. Following
 * docs/DEPLOY.md to the letter ended in Compose refusing to start, over a
 * setting that same page calls optional.
 */
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8")
const compose = read("docker-compose.prod.yml")

it("requires only settings that .env.prod.example has you fill in", () => {
  // Compose checks these for every service, also one whose profile is off.
  const required = [...compose.matchAll(/\$\{(\w+):?\?/g)].map(([, name]) => name)
  const filledIn = [...read(".env.prod.example").matchAll(/^(\w+)=./gm)].map(([, name]) => name)

  expect(required).toContain("POSTGRES_PASSWORD")
  expect(required.filter((name) => !filledIn.includes(name))).toEqual([])
})

it.each(["docker-compose.yml", "docker-compose.prod.yml"])("%s hands the app every AI setting it knows", (file) => {
  // Only Groq's key got through: the others could be filled in, and did nothing.
  const app = read(file)
  for (const provider of ["GROQ", "OPENAI", "ANTHROPIC", "DEEPSEEK", "GEMINI"]) {
    for (const name of [`${provider}_API_KEY`, `${provider}_MODEL`, `${provider}_INSIGHTS_MODEL`]) {
      expect(app).toContain(`      ${name}: \${${name}:-}\n`)
    }
  }
  expect(app).toContain("      AI_PROVIDER: ${AI_PROVIDER:-groq}\n")
})

it("keeps a connection open for longer than Caddy does", () => {
  // Whoever closes first may do so just when the other sends something. Caddy keeps what
  // it does not use for two minutes, and answers 502 to a POST that got lost this way.
  const [, wait] = /^ENV KEEP_ALIVE_TIMEOUT=(\d+)$/m.exec(read("Dockerfile")) ?? []
  expect(Number(wait)).toBeGreaterThan(120_000)
})

it("says what is missing when push is turned on without CRON_SECRET", () => {
  const sidecar = compose.slice(compose.indexOf("reminders-cron:"))
  const script = /- \|\n([\s\S]*?)\n {4}\w/.exec(sidecar)![1].replaceAll("$$", "$")

  const run = spawnSync("sh", ["-c", script], {
    env: { PATH: process.env.PATH, CRON_SECRET: "" } as unknown as NodeJS.ProcessEnv,
    encoding: "utf8",
    timeout: 5_000, // without the check it retries for ever
  })

  expect(run.stdout).toContain("CRON_SECRET")
  expect(run.status).toBe(1)
})

it.each([
  "README.md",
  "DEPLOYMENT.md",
  "docs/DEPLOY.md",
  "docker-compose.prod.yml",
  ".env.prod.example",
  "backup.sh",
  "restore.sh",
])("%s gives production commands that work as written", (file) => {
  // Without --env-file nothing is set, and every command is refused: logs and
  // down as much as up. The hyphenated docker-compose is the retired version 1.
  const commands = read(file).match(/docker[- ]compose (-|up|down|stop|start|pull|exec|logs|ps).*/g) ?? []

  const works = /^docker compose -f docker-compose\.prod\.yml --env-file \.env\.prod /
  expect(commands.filter((c) => !works.test(c))).toEqual([])
})
