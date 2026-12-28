import { useState } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent, { type UserEvent } from "@testing-library/user-event"
import Modal, { useUnsaved } from "@/components/ui/Modal"

const confirm = jest.spyOn(window, "confirm")

beforeEach(() => confirm.mockReset())

/** A button that opens it, inside a card that can be dragged. */
function Card({ onDrag, children }: { onDrag?: () => void; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-testid="card" onPointerDown={onDrag}>
      <button onClick={() => setOpen(true)}>Edit</button>
      {open && (
        <Modal label="Edit task" onClose={() => setOpen(false)}>
          <p>Some text</p>
          {children}
        </Modal>
      )}
    </div>
  )
}

async function open(card = <Card />) {
  const user = userEvent.setup()
  render(card)
  await user.click(screen.getByRole("button", { name: "Edit" }))
  return user
}
const dialog = () => screen.queryByRole("dialog", { name: "Edit task" })

it("is a dialog with a name, outside of what opened it", async () => {
  await open()
  expect(dialog()).toBeInTheDocument()
  expect(screen.getByTestId("card")).not.toContainElement(dialog())
})

it("does not pass a drag over its text on to the card that opened it", async () => {
  const onDrag = jest.fn()
  await open(<Card onDrag={onDrag} />)
  onDrag.mockClear()
  fireEvent.pointerDown(screen.getByText("Some text"))
  expect(onDrag).not.toHaveBeenCalled()
})

describe("the keyboard", () => {
  it("is in it while it is open, and back where it was afterwards", async () => {
    const user = await open()
    expect(dialog()).toHaveFocus()
    await user.keyboard("{Escape}")
    expect(dialog()).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Edit" })).toHaveFocus()
  })

  it("goes to the field that asks for it", async () => {
    await open(<Card><input aria-label="Title" autoFocus /></Card>)
    expect(screen.getByLabelText("Title")).toHaveFocus()
  })

  it("still works once the button in use has disabled itself", async () => {
    await open()
    expect(dialog()).toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(dialog()).not.toBeInTheDocument()
  })
})

it("puts the page behind it out of reach, but not what belongs in front", async () => {
  const user = userEvent.setup()
  const { container } = render(<Card />)
  const reminders = document.body.appendChild(document.createElement("div"))
  reminders.setAttribute("data-over-modals", "")

  await user.click(screen.getByRole("button", { name: "Edit" }))
  expect(container).toHaveAttribute("inert")
  expect(reminders).not.toHaveAttribute("inert")

  await user.keyboard("{Escape}")
  expect(container).not.toHaveAttribute("inert")
  reminders.remove()
})

it("answers Escape only when it is the one in front", async () => {
  const user = await open(<Card><Card /></Card>)
  await user.click(screen.getAllByRole("button", { name: "Edit" })[1])
  expect(screen.getAllByRole("dialog")).toHaveLength(2)

  await user.keyboard("{Escape}")
  expect(screen.getAllByRole("dialog")).toHaveLength(1)
  // The page is still behind the one that is left.
  expect(screen.getAllByTestId("card")[0].parentElement).toHaveAttribute("inert")
  await user.keyboard("{Escape}")
  expect(dialog()).not.toBeInTheDocument()
})

describe("a click beside it", () => {
  const beside = () => dialog()!.parentElement!

  it("closes it, and one in it does not", async () => {
    const user = await open()
    await user.click(screen.getByText("Some text"))
    expect(dialog()).toBeInTheDocument()
    await user.click(beside())
    expect(dialog()).not.toBeInTheDocument()
  })

  it("does not count when it began in it, as when selecting text", async () => {
    const user = await open()
    await user.pointer([
      { keys: "[MouseLeft>]", target: screen.getByText("Some text") },
      { target: beside() },
    ])
    fireEvent.click(beside()) // what a browser makes of it: their common ancestor
    expect(dialog()).toBeInTheDocument()
  })
})

describe("what a form in it holds", () => {
  function Form() {
    const [title, setTitle] = useState("Buy milk")
    const [reminders, setReminders] = useState<string[]>([])
    useUnsaved({ title, reminders })
    return (
      <form>
        <input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="button" onClick={() => setReminders(["9:00"])}>Remind me</button>
        <button type="button" onClick={() => setReminders([])}>Never mind</button>
      </form>
    )
  }
  const dialogWithForm = <Card><Form /></Card>

  it.each([
    ["typed", (user: UserEvent) => user.type(screen.getByLabelText("Title"), " and bread")],
    ["chosen with a button", (user: UserEvent) => user.click(screen.getByRole("button", { name: "Remind me" }))],
  ])("%s, is only thrown away after asking", async (_, change) => {
    const user = await open(dialogWithForm)
    await change(user)

    confirm.mockReturnValue(false)
    await user.keyboard("{Escape}")
    expect(confirm).toHaveBeenCalledWith("Discard your changes?")
    expect(dialog()).toBeInTheDocument()

    confirm.mockReturnValue(true)
    await user.keyboard("{Escape}")
    expect(dialog()).not.toBeInTheDocument()
  })

  it("is not asked about when it is as it was", async () => {
    const user = await open(dialogWithForm)
    await user.type(screen.getByLabelText("Title"), "s{Backspace}")
    await user.click(screen.getByRole("button", { name: "Remind me" }))
    await user.click(screen.getByRole("button", { name: "Never mind" }))
    await user.keyboard("{Escape}")
    expect(confirm).not.toHaveBeenCalled()
    expect(dialog()).not.toBeInTheDocument()
  })

  it("is not asked about once the form has made way for something else", async () => {
    function Steps() {
      const [done, setDone] = useState(false)
      return done ? <p>Thanks</p> : <><Form /><button onClick={() => setDone(true)}>Next</button></>
    }
    const user = await open(<Card><Steps /></Card>)
    await user.type(screen.getByLabelText("Title"), " and bread")
    await user.click(screen.getByRole("button", { name: "Next" }))
    await user.keyboard("{Escape}")
    expect(confirm).not.toHaveBeenCalled()
    expect(dialog()).not.toBeInTheDocument()
  })
})
