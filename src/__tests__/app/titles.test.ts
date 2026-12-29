/**
 * @jest-environment node
 *
 * What a tab, a bookmark and a screen reader call a page. They were all called the same, in
 * English.
 */
import { readdirSync, readFileSync } from "fs"
import { join } from "path"
import { titled } from "@/lib/i18n/server"

let mockWanted = "en-US"
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: () => mockWanted }),
}))

const pages = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? pages(join(dir, entry.name)) : entry.name === "page.tsx" ? [join(dir, entry.name)] : [],
  )

it("every page has a name of its own", () => {
  // The first one is the site itself.
  const named = pages("src/app").filter((path) => path !== join("src/app", "page.tsx")).map((path) => ({
    path,
    name: /^export const generateMetadata = titled\("(.+)"\)$/m.exec(readFileSync(path, "utf8"))?.[1],
  }))
  expect(named.length).toBeGreaterThan(8)
  expect(named.filter(({ name }) => !name)).toEqual([])
  expect(new Set(named.map(({ name }) => name)).size).toBe(named.length)
})

it.each([
  ["en-US", "Tasks"],
  ["id-ID,id;q=0.9", "Tugas"],
])("it is in the language of who asks (%s)", async (wanted, title) => {
  mockWanted = wanted
  expect(await titled("Tasks")()).toEqual({ title })
})
