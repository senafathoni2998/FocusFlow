import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

const mockCreate = jest.fn().mockResolvedValue({ success: true })
const mockUpdate = jest.fn().mockResolvedValue({ success: true })
jest.mock("@/app/actions/goals", () => ({
  createGoal: (...a: any) => mockCreate(...a),
  updateGoal: (...a: any) => mockUpdate(...a),
}))

import GoalForm from "@/components/goals/GoalForm"
import { LanguageProvider } from "@/lib/i18n/client"

const running = {
  id: "g1", title: "Marathon", icon: "🏃", color: "primary", progressType: "numeric", targetValue: 42.195,
  currentValue: 12.5, unit: "km", manualProgress: 0, targetDate: null, status: "active", description: null,
} as any

describe("GoalForm", () => {
  beforeEach(() => jest.clearAllMocks())

  // The browser refused the form, whatever was changed in it.
  it("can be saved with a target that is no whole number", async () => {
    render(<GoalForm goal={running} />)
    expect(screen.getByLabelText("Target")).toBeValid()
    await userEvent.type(screen.getByLabelText("Title *"), " in May")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(mockUpdate).toHaveBeenCalledWith("g1", expect.objectContaining({ title: "Marathon in May", targetValue: 42.195 }))
  })

  it("does not take a year that was mistyped", async () => {
    render(<GoalForm goal={running} />)
    fireEvent.change(screen.getByLabelText("Deadline"), { target: { value: "0202-12-28" } })
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("takes how far one is, and sends it only when it was changed", async () => {
    render(<GoalForm goal={running} />)
    const sofar = screen.getByLabelText("So far")
    expect(sofar).toHaveValue("12.5")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    // It may have gone up elsewhere in the meantime.
    expect(mockUpdate.mock.calls[0][1]).not.toHaveProperty("currentValue")

    await userEvent.clear(sofar)
    await userEvent.type(sofar, "17.8")
    expect(sofar).toBeValid()
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(mockUpdate).toHaveBeenLastCalledWith("g1", expect.objectContaining({ currentValue: 17.8 }))
  })

  it("takes a percentage in the same way", async () => {
    render(<GoalForm goal={{ ...running, progressType: "manual", targetValue: null, manualProgress: 35 }} />)
    const done = screen.getByLabelText("Percent done")
    expect(done).toHaveValue(35)
    await userEvent.clear(done)
    await userEvent.type(done, "42")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(mockUpdate).toHaveBeenCalledWith("g1", expect.objectContaining({ manualProgress: 42 }))
    expect(mockUpdate.mock.calls[0][1]).not.toHaveProperty("currentValue")
  })

  it("starts a new goal where one is already", async () => {
    render(<GoalForm />)
    await userEvent.type(screen.getByLabelText("Title *"), "Read 12 books")
    await userEvent.selectOptions(screen.getByLabelText("Progress"), "numeric")
    await userEvent.clear(screen.getByLabelText("So far"))
    await userEvent.type(screen.getByLabelText("So far"), "3")
    await userEvent.click(screen.getByRole("button", { name: "Create Goal" }))
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ currentValue: 3, targetValue: 10 }))
  })

  it("reads what is saved up in rupiah as it is written", async () => {
    render(<LanguageProvider language="id"><GoalForm goal={running} /></LanguageProvider>)
    expect(screen.getByLabelText("Target")).toHaveValue("42,195")
    for (const [label, typed] of [["Sejauh ini", "2.500.000"], ["Target", "10.000.000"]]) {
      await userEvent.clear(screen.getByLabelText(label))
      await userEvent.type(screen.getByLabelText(label), typed)
    }
    await userEvent.click(screen.getByRole("button", { name: "Simpan" }))
    expect(mockUpdate).toHaveBeenCalledWith(running.id, expect.objectContaining({ currentValue: 2_500_000, targetValue: 10_000_000 }))
  })

  it.each([
    ["So far", "1,500", "1,500 can mean 1500 or 1.5. Write one of those."],
    ["So far", "many", "Enter how far you are: 0 or more"],
    ["Target", "1,500", "1,500 can mean 1500 or 1.5. Write one of those."],
    ["Target", "0", "Enter a target greater than 0"],
  ])("asks again when %s is %j", async (label, typed, said) => {
    render(<GoalForm goal={running} />)
    await userEvent.clear(screen.getByLabelText(label))
    await userEvent.type(screen.getByLabelText(label), typed)
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByRole("alert")).toHaveTextContent(said)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it.each(["", "-1"])("does not take %j for how far one is", async (typed) => {
    render(<GoalForm goal={running} />)
    await userEvent.clear(screen.getByLabelText("So far"))
    if (typed) await userEvent.type(screen.getByLabelText("So far"), typed)
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it("creates a goal on submit", async () => {
    render(<GoalForm />)
    await userEvent.type(screen.getByLabelText("Title *"), "Read 12 books")
    await userEvent.click(screen.getByRole("button", { name: "Create Goal" }))
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Read 12 books", progressType: "manual" })
    )
  })

  it("shows target/unit fields for a numeric goal", async () => {
    render(<GoalForm />)
    await userEvent.selectOptions(screen.getByLabelText("Progress"), "numeric")
    expect(screen.getByLabelText("Target")).toBeInTheDocument()
    expect(screen.getByLabelText("Unit")).toBeInTheDocument()
  })

  it("blocks submit when a numeric target is empty (no silent reset to 1)", async () => {
    render(<GoalForm />)
    await userEvent.type(screen.getByLabelText("Title *"), "Ship v1")
    await userEvent.selectOptions(screen.getByLabelText("Progress"), "numeric")
    await userEvent.clear(screen.getByLabelText("Target"))
    await userEvent.click(screen.getByRole("button", { name: "Create Goal" }))
    expect(mockCreate).not.toHaveBeenCalled()
    expect(screen.getByText(/target greater than 0/i)).toBeInTheDocument()
  })

  it("clears the description with null when emptied on edit", async () => {
    const goal = {
      id: "g1",
      title: "T",
      icon: "🎯",
      color: "primary",
      progressType: "manual",
      targetValue: null,
      currentValue: 0,
      unit: null,
      manualProgress: 0,
      targetDate: null,
      status: "active",
      description: "old notes",
    }
    render(<GoalForm goal={goal as any} />)
    await userEvent.clear(screen.getByLabelText("Notes"))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(mockUpdate).toHaveBeenCalledWith("g1", expect.objectContaining({ description: null }))
  })
})
