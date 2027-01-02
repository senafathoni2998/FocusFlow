import { randomUUID } from "crypto"
import { test, expect } from "./support/test"
import { closeDb, E2E_EMAIL, E2E_PASSWORD, remindNow, seed } from "./support/db"
import { openSearch, signIn } from "./support/board"

test.afterAll(async () => {
  await closeDb()
})

test("reminders, search and chat are there from the moment of signing in", async ({ page }) => {
  await seed([{ title: "RENT", order: 10 }])
  await remindNow("RENT")
  await signIn(page)

  await expect(page.getByRole("alert").filter({ hasText: "RENT" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Open chat assistant" })).toBeVisible()
  await openSearch(page)
})

test("an address is read letter by letter, and not as a pattern", async ({ request }) => {
  await seed([])
  const send = (path: string, email: string, password: string) =>
    request.post(`/api/v1/auth/${path}`, { headers: { "x-forwarded-for": randomUUID() }, data: { email, password } })
  expect((await send("login", E2E_EMAIL, E2E_PASSWORD)).status()).toBe(200)
  // To Postgres "_" is any letter. This was the same account, and had ten guesses of its own.
  const underscore = E2E_EMAIL.replace("e2e", "e_e")
  expect((await send("login", underscore, E2E_PASSWORD)).status()).toBe(401)
  // Who does have one in the address is somebody else.
  expect((await send("register", underscore, "another-password-9")).status()).toBe(201)
  expect((await send("login", underscore, "another-password-9")).status()).toBe(200)
  expect((await send("login", E2E_EMAIL, E2E_PASSWORD)).status()).toBe(200)
})

test("without an account there is no more than a little that the server reads", async ({ request }) => {
  const doors = ["/api/auth/callback/credentials", "/api/auth/signup", "/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/refresh"]
  for (const door of doors) {
    const headers = { "content-type": "application/json", "x-forwarded-for": door }
    expect((await request.post(door, { headers, data: `"${"x".repeat(20_000)}"` })).status(), door).toBe(413)
    expect((await request.post(door, { headers, data: `"${"x".repeat(2_000)}"` })).status(), door).not.toBe(413)
  }
})
