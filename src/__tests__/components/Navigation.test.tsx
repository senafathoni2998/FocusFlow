/** The menu: where it leads, what it says is open, and how it behaves on a phone. */
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { signOut } from "next-auth/react"
import { usePathname } from "next/navigation"
import Navigation from "@/components/Navigation"
import { useLinkStatus } from "next/link"

jest.mock("next-auth/react", () => ({ signOut: jest.fn() }))
jest.mock("next/navigation", () => ({
  usePathname: jest.fn(),
  useRouter: jest.fn(() => ({ push: jest.fn() })),
}))
jest.mock("next/link", () => ({
  __esModule: true,
  // The app looks at the address; a test must not leave it.
  default: ({ onClick, prefetch: _, ...props }: React.ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a {...props} onClick={(e) => (e.preventDefault(), onClick?.(e))} />
  ),
  useLinkStatus: jest.fn(),
}))
jest.mock("@/app/actions/search", () => ({ globalSearch: jest.fn() }))

const at = (pathname: string) => jest.mocked(usePathname).mockReturnValue(pathname)
const pages = () => within(screen.getByRole("navigation", { name: "Pages" }))
const menu = () => screen.getByRole("button", { name: "Menu" })

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(signOut).mockResolvedValue(undefined as never)
  jest.mocked(useLinkStatus).mockReturnValue({ pending: false })
  at("/today")
})

it("leads to every page, by links that can be opened in another tab", () => {
  render(<Navigation />)
  expect(pages().getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
    ["Today", "/today"], ["Upcoming", "/upcoming"], ["Tasks", "/tasks"], ["Habits", "/habits"],
    ["Goals", "/goals"], ["Timer", "/timer"], ["Dashboard", "/dashboard"], ["Settings", "/settings"],
  ])
  expect(screen.getByRole("link", { name: "FocusFlow" })).toHaveAttribute("href", "/today")
})

it("says which page this is, if it is one of them", () => {
  at("/habits")
  const { rerender } = render(<Navigation />)
  expect(pages().getAllByRole("link").filter((a) => a.hasAttribute("aria-current")).map((a) => a.textContent)).toEqual(["Habits"])
  at("/auth/signin")
  rerender(<Navigation />)
  expect(pages().getAllByRole("link").filter((a) => a.hasAttribute("aria-current"))).toEqual([])
})

it("says that a page is on its way, without getting in the way of anything", () => {
  jest.mocked(useLinkStatus).mockReturnValue({ pending: true })
  const { container } = render(<Navigation />)
  expect(container.querySelectorAll(".animate-pulse")).toHaveLength(8)
  expect(container.querySelector(".inset-0")).toBeNull()
})

it("signs out, and says so when it can't", async () => {
  const said = jest.spyOn(window, "alert").mockImplementation(() => {})
  render(<Navigation />)
  await userEvent.click(screen.getByRole("button", { name: "Sign Out" }))
  expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/auth/signin" })
  expect(said).not.toHaveBeenCalled()

  jest.mocked(signOut).mockRejectedValue(new TypeError("Failed to fetch"))
  await userEvent.click(screen.getByRole("button", { name: "Sign Out" }))
  expect(said).toHaveBeenCalledWith("Couldn't reach the server. Check your connection and try again.")
})

it("opens the search for whoever has no Ctrl key", async () => {
  const asked = jest.fn()
  window.addEventListener("open-search", asked)
  render(<Navigation />)
  for (const button of screen.getAllByRole("button", { name: "Search" })) await userEvent.click(button)
  expect(asked).toHaveBeenCalledTimes(2) // in the bar of a phone, and in the menu at the side
})

describe("on a phone", () => {
  it("is opened and closed by its button", async () => {
    render(<Navigation />)
    expect(menu()).toHaveAttribute("aria-expanded", "false")
    await userEvent.click(menu())
    expect(menu()).toHaveAttribute("aria-expanded", "true")
    await userEvent.click(menu())
    expect(menu()).toHaveAttribute("aria-expanded", "false")
  })

  it("closes once the next page is there, and not before", async () => {
    const { rerender } = render(<Navigation />)
    await userEvent.click(menu())
    await userEvent.click(pages().getByRole("link", { name: "Goals" }))
    expect(menu()).toHaveAttribute("aria-expanded", "true")
    at("/goals")
    rerender(<Navigation />)
    expect(menu()).toHaveAttribute("aria-expanded", "false")
  })

  it("closes at once for the page that is open already", async () => {
    render(<Navigation />)
    await userEvent.click(menu())
    await userEvent.click(pages().getByRole("link", { name: "Today" }))
    expect(menu()).toHaveAttribute("aria-expanded", "false")
  })
})
