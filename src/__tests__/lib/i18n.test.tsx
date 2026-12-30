import { render, screen } from "@testing-library/react"
import { translator } from "@/lib/i18n"
import { clientT, LanguageProvider, useT } from "@/lib/i18n/client"
import { chosenLanguage } from "@/lib/i18n/server"

let mockCookie: string | undefined
let mockWanted = ""
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => mockCookie && { value: mockCookie } }),
  headers: async () => ({ get: () => mockWanted }),
}))

const [en, id] = [translator("en"), translator("id")]

it("says a text in the language, and in English what it can't", () => {
  expect(en("Settings")).toBe("Settings")
  expect(id("Settings")).toBe("Pengaturan")
  expect(id("Nobody has said this in Indonesian")).toBe("Nobody has said this in Indonesian")
})

it("puts in what belongs there, and nothing in place of a name that it does not know", () => {
  expect(en("Moved “{title}” to {day}", { title: "{day}", day: "Mon" })).toBe("Moved “{day}” to Mon")
  expect(en("{n} of {all}", { n: 0 })).toBe("0 of {all}")
})

it("counts", () => {
  expect(en.count(1, "1 task", "{n} tasks")).toBe("1 task")
  expect(en.count(0, "1 task", "{n} tasks")).toBe("0 tasks")
  expect(id.count(1, "1 task", "{n} tasks")).toBe("1 tasks") // not in the list, so in English, but the one there is
})

it("has days and times in the order that they are said in", () => {
  expect([en.day("2026-12-29"), en.longDay("2026-12-29"), en.date("2026-12-29")]).toEqual(["Tue, Dec 29", "Tuesday, December 29", "Dec 29"])
  expect([id.day("2026-12-29"), id.longDay("2026-08-17"), id.date("2026-12-29")]).toEqual(["Sel, 29 Des", "Senin, 17 Agustus", "29 Des"])
  expect(id.month(new Date(2026, 11, 1))).toBe("Desember 2026")
  expect([75, 120, 45, 0].map(en.minutes)).toEqual(["1h 15m", "2h", "45m", "0m"])
  expect([75, 120, 45, 0].map(id.minutes)).toEqual(["1 j 15 m", "2 j", "45 m", "0 m"])
})

it.each([
  [{ freq: "daily" }, "Daily", "Tiap hari"],
  [{ freq: "weekly", interval: 2 }, "Every 2 weeks", "Tiap 2 minggu"],
  [{ freq: "weekly", byWeekday: [4, 2] }, "Tue, Thu", "Tiap Sel, Kam"],
  [{ freq: "weekly", byWeekday: [1, 2, 3, 4, 5] }, "Weekdays", "Tiap hari kerja"],
  [{ freq: "weekly", interval: 2, byWeekday: [1] }, "Every 2 weeks: Mon", "Tiap 2 minggu: Sen"],
  [{ freq: "nonsense" }, "Repeats", "Berulang"],
])("says how %j repeats", (rule, english, indonesian) => {
  expect(en.repeat(rule)).toBe(english)
  expect(id.repeat(rule)).toBe(indonesian)
})

it.each([
  [8, "8", "8"],
  [42.25, "42.25", "42,25"],
  [42.195, "42.2", "42,2"],
  [0.1 + 0.2, "0.3", "0,3"],
  [2500, "2,500", "2.500"],
  [2_500_000, "2,500,000", "2.500.000"],
])("writes the number %s", (n, english, indonesian) => {
  expect(en.number(n)).toBe(english)
  expect(id.number(n)).toBe(indonesian)
})

it("writes a number out in full where somebody has to agree to it", () => {
  expect([en.number(42.195, 6), id.number(42.195, 6), id.number(7500, 6)]).toEqual(["42.195", "42,195", "7.500"])
})

it("reaches every component, and what is none", () => {
  const Word = () => <p>{useT()("Settings")}</p>
  const { unmount } = render(<Word />)
  expect(screen.getByText("Settings")).toBeInTheDocument()
  unmount()
  render(<LanguageProvider language="id"><Word /></LanguageProvider>)
  expect(screen.getByText("Pengaturan")).toBeInTheDocument()
  expect(clientT()("Settings")).toBe("Pengaturan")
})

it.each([
  [undefined, "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7", "id"],
  [undefined, "en-US,en;q=0.9,id;q=0.8", "en"],
  [undefined, "de-DE,id;q=0.5", "id"],
  [undefined, "de", "en"],
  [undefined, "", "en"],
  ["en", "id-ID", "en"],
  ["id", "en-US", "id"],
  ["xx", "id", "id"],
])("with the cookie %s and a browser that wants %j it is %s", async (cookie, wanted, language) => {
  mockCookie = cookie
  mockWanted = wanted
  expect(await chosenLanguage()).toBe(language)
})
