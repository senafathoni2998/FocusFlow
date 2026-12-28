import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import NameDialog from "@/components/tasks/NameDialog"

jest.mock("next/navigation", () => jest.requireActual("next/dist/client/components/unrecognized-action-error"))

const onSave = jest.fn()
const onDelete = jest.fn()
const onClose = jest.fn()
const confirm = jest.spyOn(window, "confirm")
beforeEach(() => {
  jest.clearAllMocks()
  onSave.mockResolvedValue({})
  onDelete.mockResolvedValue({})
  render(
    <NameDialog
      what="list" name="Hoem" color="#2563eb" onSave={onSave} onClose={onClose}
      onDelete={{ says: "Delete this list? Its tasks move to the Inbox.", run: onDelete }}
    />,
  )
})

it("changes the name and the colour", async () => {
  expect(screen.getByRole("radio", { name: "Blue" })).toBeChecked()
  const name = screen.getByLabelText("Name of the list")
  await userEvent.clear(name)
  await userEvent.type(name, " Home ")
  await userEvent.click(screen.getByRole("radio", { name: "Green" }))
  await userEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(onSave).toHaveBeenCalledWith({ name: "Home", color: "#16a34a" })
  await waitFor(() => expect(onClose).toHaveBeenCalled())
})

it("stays open and says why when that is refused", async () => {
  onSave.mockResolvedValue({ error: "You already have a tag with that name" })
  await userEvent.type(screen.getByLabelText("Name of the list"), "x{Enter}")
  expect(await screen.findByRole("alert")).toHaveTextContent("You already have a tag with that name")
  expect(onClose).not.toHaveBeenCalled()
})

it("deletes after asking, for that can't be undone", async () => {
  confirm.mockReturnValueOnce(false).mockReturnValueOnce(true)
  const press = () => userEvent.click(screen.getByRole("button", { name: "Delete list" }))
  await press()
  expect(confirm).toHaveBeenCalledWith("Delete this list? Its tasks move to the Inbox.")
  expect(onDelete).not.toHaveBeenCalled()
  await press()
  expect(onDelete).toHaveBeenCalledTimes(1)
})
