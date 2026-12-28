/** Pages for when there is no page. */
import { fireEvent, render, screen } from "@testing-library/react"
import PageError from "@/app/error"
import NotFound from "@/app/not-found"
import SignInPage from "@/app/auth/signin/page"
import SignUpPage from "@/app/auth/signup/page"

jest.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) }))
jest.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }), signIn: jest.fn(), getProviders: jest.fn() }))
afterEach(() => delete process.env.ALLOW_SIGNUP)

it("an error can be tried again, and says what to look for in the log", () => {
  jest.spyOn(console, "error").mockImplementation(() => {})
  const reset = jest.fn()
  render(<PageError error={Object.assign(new Error("db down"), { digest: "123" })} reset={reset} />)
  expect(screen.getByRole("heading")).toHaveTextContent("This page didn't load")
  expect(screen.getByText("In the log of the server this is error 123.")).toBeInTheDocument()
  expect(screen.queryByText(/db down/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(reset).toHaveBeenCalled()
  expect(screen.getByRole("link", { name: "Go to Today" })).toHaveAttribute("href", "/today")
})

it("a page that is not there leads to one that is", () => {
  render(<NotFound />)
  expect(screen.getByRole("heading")).toHaveTextContent("There is no such page")
  expect(screen.getByRole("link", { name: "Go to Today" })).toBeInTheDocument()
})

it("a server without new accounts does not offer one, nor a form that would be refused", () => {
  const { unmount } = render(<SignInPage />)
  expect(screen.getByRole("link", { name: "Sign up" })).toBeInTheDocument()
  unmount()
  process.env.ALLOW_SIGNUP = "false"
  const closed = render(<SignInPage />)
  expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument()
  expect(screen.queryByRole("link", { name: "Sign up" })).not.toBeInTheDocument()
  closed.unmount()
  render(<SignUpPage />)
  expect(screen.getByRole("heading")).toHaveTextContent("No new accounts here")
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument()
})
