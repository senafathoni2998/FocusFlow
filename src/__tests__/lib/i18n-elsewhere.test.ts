/**
 * @jest-environment node
 */
import { translator } from "@/lib/i18n"
import { generateWeeklyReview } from "@/lib/weeklyReview"
import { getAIClient } from "@/lib/aiProviders"

let mockWanted = ""
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: () => mockWanted }),
}))
jest.mock("@/lib/aiProviders", () => ({ ...jest.requireActual("@/lib/aiProviders"), getAIClient: jest.fn() }))

const [en, id] = [translator("en"), translator("id")]
const week = { completedTasks: [{ title: "Sewa" }], pendingTasks: [], sessions: [], habits: [], goals: [] }

it("leaves off in English what only tells two words apart", () => {
  expect([en("Later|week"), id("Later|week")]).toEqual(["Later", "Berikutnya"])
  expect([en("Later"), id("Later")]).toEqual(["Later", "Nanti"])
})

it("says in Indonesian what the server said, also with a number or a day in it", () => {
  expect(id.said("Task not found")).toBe("Tugas tidak ditemukan")
  expect(id.said("A task can have at most 20 tags.")).toBe("Satu tugas maksimal 20 label.")
  expect(id.said("This was finished already. It is on Mon, Dec 28 now.")).toBe("Ini sudah diselesaikan. Sekarang jadwalnya Sen, 28 Des.")
  expect(id.said("Something that a provider made up")).toBe("Something that a provider made up")
  expect(en.said("A task can have at most 20 tags.")).toBe("A task can have at most 20 tags.")
})

it.each([
  ["en-US", "✅ Completed 1 task this week, including \"Sewa\".", false],
  ["id-ID", "✅ 1 tugas selesai minggu ini, termasuk \"Sewa\".", true],
])("reviews the week for a browser that wants %s", async (wanted, first, asks) => {
  mockWanted = wanted
  jest.spyOn(console, "error").mockImplementation(() => {})
  const create = jest.fn().mockRejectedValue(new Error("down"))
  jest.mocked(getAIClient).mockReturnValue({ providerId: "groq", chatModel: "m", client: { chat: { completions: { create } } } } as never)

  const review = await generateWeeklyReview(week)

  expect(review.recap[0]).toBe(first)
  expect(create.mock.calls[0][0].messages[0].content.includes("Indonesian")).toBe(asks)
})
