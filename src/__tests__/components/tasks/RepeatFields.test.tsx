import { useState } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import RepeatFields from "@/components/tasks/RepeatFields"
import { simply, type Repeat } from "@/lib/recurrence"

const TUESDAY = "2026-12-29"
let now: { repeat: Repeat | null; day: string }

function Form({ start, day }: { start: Repeat | null; day: string }) {
  const [state, setState] = useState({ repeat: start, day })
  now = state
  return (
    <>
      <label htmlFor="r">Repeat</label>
      <RepeatFields
        id="r"
        value={state.repeat}
        day={state.day}
        onChange={(repeat, day) => setState({ repeat, day })}
        className=""
      />
    </>
  )
}
const open = (start: Repeat | null = null, day = TUESDAY) => render(<Form start={start} day={day} />)
const choose = (label: string, value: string) => userEvent.selectOptions(screen.getByLabelText(label), value)
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }))
const pressed = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.getAttribute("aria-label"))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

it("starts with how often, and a task without a date gets one", async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 28, 9), advanceTimers: true })
  open(null, "")
  expect(screen.queryByLabelText("Every how many")).not.toBeInTheDocument()
  await choose("Repeat", "monthly")
  expect(now).toEqual({ repeat: simply("monthly"), day: "2026-12-28" })
  await choose("Repeat", "")
  expect(now.repeat).toBeNull()
  jest.useRealTimers()
})

it("takes every so many, and nothing that makes no sense", async () => {
  open(simply("weekly"))
  type("Every how many", "2")
  expect(now.repeat!.interval).toBe(2)
  expect(screen.getByText(/^Every\s*weeks$/)).toBeInTheDocument()
  for (const typed of ["", "0", "100", "1.5"]) type("Every how many", typed)
  expect(now.repeat!.interval).toBe(2)
  fireEvent.blur(screen.getByLabelText("Every how many"))
  expect(screen.getByLabelText("Every how many")).toHaveValue(2)
})

it("is on the weekday of its date until there are others, and the date goes along", async () => {
  open(simply("weekly"))
  expect(pressed()).toEqual(["Tuesday"])
  await press("Thursday")
  expect(now).toMatchObject({ repeat: { byWeekday: [2, 4] }, day: TUESDAY })
  await press("Tuesday")
  expect(now).toMatchObject({ repeat: { byWeekday: [4] }, day: "2026-12-31" })
  await press("Thursday") // there has to be one
  expect(pressed()).toEqual(["Thursday"])
})

it("is a plain weekly one again when only its own day is left", async () => {
  open({ ...simply("weekly"), byWeekday: [2, 4] })
  await press("Thursday")
  expect(now.repeat).toEqual(simply("weekly"))
})

it("counts from the day it is finished, but not on days of the week", async () => {
  open(simply("weekly"))
  await userEvent.click(screen.getByLabelText("Count from the day it is finished"))
  expect(now.repeat!.anchorMode).toBe("completion")
  await press("Thursday")
  expect(now.repeat!.anchorMode).toBe("due")
  expect(screen.queryByLabelText("Count from the day it is finished")).not.toBeInTheDocument()
})

it("ends on a day, or after so many times, or never", async () => {
  open(simply("weekly"))
  await choose("Ends", "until")
  expect(now.repeat).toMatchObject({ until: "2027-01-29", times: null })
  type("Last day", "0002-03-01") // on the way to 2027
  expect(now.repeat!.until).toBe("2027-01-29")
  type("Last day", "2027-03-01")
  expect(now.repeat!.until).toBe("2027-03-01")
  await choose("Ends", "times")
  type("How many more times", "3")
  expect(now.repeat).toMatchObject({ until: null, times: 3 })
  await choose("Ends", "")
  expect(now.repeat).toEqual(simply("weekly"))
})

it("loses its days with another frequency", async () => {
  open({ ...simply("weekly"), byWeekday: [2, 4], times: 5 })
  await choose("Repeat", "monthly")
  expect(now.repeat).toEqual({ ...simply("monthly"), times: 5 })
})
