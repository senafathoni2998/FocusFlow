import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import HabitAmount from "@/components/habits/HabitAmount"
import { LanguageProvider } from "@/lib/i18n/client"
import type { Language } from "@/lib/i18n"
import type { Habit } from "@/types/habit"

const water: Habit = {
  id: "h1", name: "Drink water", icon: "💧", color: "primary", frequencyType: "daily", weekdays: [], weeklyTarget: 1,
  goalType: "amount", targetAmount: 2000, unit: "ml", archived: false,
}
const onCheckIn = jest.fn()
beforeEach(() => jest.clearAllMocks())

/** The box, once it is open. */
const opened = async (amount: number, habit: Partial<Habit> = {}, language: Language = "en") => {
  const box = (day: string, now = amount) => (
    <LanguageProvider language={language}>
      <HabitAmount habit={{ ...water, ...habit }} amount={now} day={day} onCheckIn={onCheckIn} />
    </LanguageProvider>
  )
  const { rerender } = render(box("2026-12-30"))
  await userEvent.click(screen.getByRole("button"))
  return { ...within(screen.getByRole("dialog", { name: "Drink water" })), later: (day: string, now: number) => rerender(box(day, now)) }
}
const typed = (what: string) => userEvent.keyboard(what)

it("shows how much it is, and opens a box to type in", async () => {
  const box = await opened(1250)
  expect(screen.getByRole("button", { name: "1,250/2,000 ml Enter an amount", hidden: true })).toBeInTheDocument()
  expect(box.getByText("1,250 of 2,000 ml so far")).toBeInTheDocument()
  expect(box.getByLabelText("Amount (ml)")).toHaveFocus()
})

it("adds what was typed, and says beforehand what that makes", async () => {
  const box = await opened(1250)
  await typed("250")
  await userEvent.click(box.getByRole("button", { name: "Add, makes 1,500 ml" }))
  expect(onCheckIn.mock.calls).toEqual([[{ delta: 250 }, "2026-12-30"]])
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(screen.getByRole("button", { name: /^1,250/ })).toHaveFocus()
})

it("makes it what was typed, for who reads the total from elsewhere", async () => {
  const box = await opened(3000, { targetAmount: 10_000, unit: "steps" })
  await typed("7500")
  await userEvent.click(box.getByRole("button", { name: "Make it 7,500 steps" }))
  expect(onCheckIn.mock.calls).toEqual([[{ amount: 7500 }, "2026-12-30"]])
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
})

it("adds on Enter", async () => {
  await opened(1250)
  await typed("250{Enter}")
  expect(onCheckIn.mock.calls).toEqual([[{ delta: 250 }, "2026-12-30"]])
})

it("has one button while there is nothing yet, for both would do the same", async () => {
  const box = await opened(0)
  await typed("250")
  expect(box.getAllByRole("button").map((b) => b.textContent)).toEqual(["Add, makes 250 ml", "Cancel"])
})

it("can take a day back to nothing", async () => {
  const box = await opened(1250)
  await typed("0")
  expect(box.getByRole("button", { name: "Add" })).toBeDisabled()
  await userEvent.click(box.getByRole("button", { name: "Make it 0 ml" }))
  expect(onCheckIn.mock.calls).toEqual([[{ amount: 0 }, "2026-12-30"]])
})

it.each(["", "-5", "2000000000000", "many"])("does nothing with %j", async (what) => {
  const box = await opened(1250)
  if (what) await typed(what)
  await typed("{Enter}")
  expect(box.getByRole("button", { name: "Add" })).toBeDisabled()
  expect(box.getByRole("button", { name: "Make it this much" })).toBeDisabled()
  expect(onCheckIn).not.toHaveBeenCalled()
})

it("writes numbers as the language does, and in full: nobody agrees to half a decimal", async () => {
  const box = await opened(1.5, { targetAmount: 42.195, unit: null }, "id")
  expect(box.getByText("1,5 dari 42,2 sejauh ini")).toBeInTheDocument()
  await typed("10.000")
  expect(box.getByText("10.000 bisa berarti 10000 atau 10. Tulis salah satunya.")).toBeInTheDocument()
  expect(box.getByRole("button", { name: "Tambah" })).toBeDisabled()
  await userEvent.clear(box.getByLabelText("Jumlah"))
  await typed("0,125")
  expect(box.getByRole("button", { name: "Tambah, jadi 1,625" })).toBeEnabled()
  expect(box.getByRole("button", { name: "Jadikan 0,125" })).toBeEnabled()
})

it("counts for the day on which it was opened, also when that ends meanwhile", async () => {
  const box = await opened(1250)
  await typed("250")
  box.later("2026-12-31", 0)
  await userEvent.click(box.getByRole("button", { name: "Add, makes 1,500 ml" }))
  expect(onCheckIn.mock.calls).toEqual([[{ delta: 250 }, "2026-12-30"]])
})

it("can be left without counting anything", async () => {
  const box = await opened(1250)
  await typed("250")
  await userEvent.click(box.getByRole("button", { name: "Cancel" }))
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(onCheckIn).not.toHaveBeenCalled()
})
