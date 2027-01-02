/**
 * Unit tests for src/app/auth/signin/page.tsx
 *
 * Tests cover:
 * - Form rendering with email and password inputs
 * - A wrong password, and coming from a new account
 * - Link to signup page
 * - Styling classes
 *
 * Where signing in leads to is in e2e/sign-in.spec.ts.
 */

import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import SignInPage from "@/app/auth/signin/page"

// Mock next/navigation
let mockSearch = ""
jest.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(mockSearch),
}))

// Mock next-auth/react
jest.mock("next-auth/react", () => ({
  getProviders: jest.fn(async () => ({ credentials: {} })),
  signIn: jest.fn(),
  useSession: jest.fn(() => ({
    data: null,
    status: "unauthenticated",
  })),
}))

import { getProviders, useSession, signIn } from "next-auth/react"

const mockUseSession = useSession as jest.MockedFunction<typeof useSession>
const mockSignIn = signIn as jest.MockedFunction<typeof signIn>

describe("SignIn Page", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockSearch = ""

    // Default to unauthenticated state
    mockUseSession.mockReturnValue({
      data: null,
      status: "unauthenticated",
    })
  })

  describe("Form Rendering", () => {

    it("should render heading", () => {
      render(<SignInPage />)

      expect(screen.getByText("Welcome Back")).toBeInTheDocument()
    })

    it("should render subtitle", () => {
      render(<SignInPage />)

      expect(screen.getByText("Sign in to your FocusFlow account")).toBeInTheDocument()
    })

    it("says who can help with a forgotten password, for no email is sent", async () => {
      render(<SignInPage />)
      const answer = screen.getByText(/^Whoever runs this server can give you a new one/)
      expect(answer).not.toBeVisible()
      await userEvent.click(screen.getByText("Forgot your password?"))
      expect(answer).toBeVisible()
    })

    it("should render email input", () => {
      render(<SignInPage />)

      const emailInput = screen.getByPlaceholderText("you@example.com")
      expect(emailInput).toBeInTheDocument()
      expect(emailInput).toHaveAttribute("type", "email")
    })

    it("should render password input", () => {
      render(<SignInPage />)

      const passwordInput = screen.getByPlaceholderText("••••••••")
      expect(passwordInput).toBeInTheDocument()
      expect(passwordInput).toHaveAttribute("type", "password")
    })

    it("should render sign in button", () => {
      render(<SignInPage />)

      const submitButton = screen.getAllByRole("button").find(btn => btn.textContent?.includes("Sign In"))
      expect(submitButton).toBeInTheDocument()
    })

    it("should render signup link", () => {
      render(<SignInPage />)

      const signupLink = screen.getByText("Sign up")
      expect(signupLink).toBeInTheDocument()
      expect(signupLink.closest("a")).toHaveAttribute("href", "/auth/signup")
    })
  })

  describe("Form Input Behavior", () => {
    it("should allow typing email", async () => {
      const user = userEvent.setup()

      render(<SignInPage />)

      const emailInput = screen.getByPlaceholderText("you@example.com")
      await user.type(emailInput, "test@example.com")

      expect(emailInput).toHaveValue("test@example.com")
    })

    it("should allow typing password", async () => {
      const user = userEvent.setup()

      render(<SignInPage />)

      const passwordInput = screen.getByPlaceholderText("••••••••")
      await user.type(passwordInput, "password123")

      expect(passwordInput).toHaveValue("password123")
    })

    it("should have email placeholder", () => {
      render(<SignInPage />)

      const emailInput = screen.getByPlaceholderText("you@example.com")
      expect(emailInput).toBeInTheDocument()
    })

    it("should have password placeholder", () => {
      render(<SignInPage />)

      const passwordInput = screen.getByPlaceholderText("••••••••")
      expect(passwordInput).toBeInTheDocument()
    })

    it("should have password with minLength", () => {
      render(<SignInPage />)

      const passwordInput = screen.getByPlaceholderText("••••••••")
      expect(passwordInput).toHaveAttribute("minLength", "6")
    })
  })

  describe("Page Layout", () => {
    it("should have centered layout", () => {
      const { container } = render(<SignInPage />)

      const mainDiv = container.querySelector(".min-h-screen.flex.items-center.justify-center")
      expect(mainDiv).toBeInTheDocument()
    })

    it("should have gray background", () => {
      const { container } = render(<SignInPage />)

      const mainDiv = container.querySelector(".bg-gray-50")
      expect(mainDiv).toBeInTheDocument()
    })

    it("should have max-width container", () => {
      const { container } = render(<SignInPage />)

      const containerDiv = container.querySelector(".max-w-md")
      expect(containerDiv).toBeInTheDocument()
    })

    it("should have white card with shadow", () => {
      const { container } = render(<SignInPage />)

      const card = container.querySelector(".bg-white.rounded-lg.shadow-md")
      expect(card).toBeInTheDocument()
    })

    it("should apply heading styles", () => {
      const { container } = render(<SignInPage />)

      const heading = container.querySelector("h1")
      expect(heading).toHaveClass("text-3xl", "font-bold", "text-center")
    })

    it("should have form spacing", () => {
      const { container } = render(<SignInPage />)

      const form = container.querySelector("form")
      expect(form).toHaveClass("space-y-6")
    })
  })

  describe("Links", () => {
    it("should have link to signup page", () => {
      render(<SignInPage />)

      const link = screen.getByText("Sign up")
      expect(link).toBeInTheDocument()
    })

    it("should have correct signup href", () => {
      render(<SignInPage />)

      const link = screen.getByText("Sign up")
      expect(link.closest("a")).toHaveAttribute("href", "/auth/signup")
    })

    it("should show signup prompt text", () => {
      render(<SignInPage />)

      expect(screen.getByText(/Don't have an account/)).toBeInTheDocument()
    })
  })

  it("says that a password was wrong, and takes another", async () => {
    mockSignIn.mockResolvedValue({ error: "CredentialsSignin" } as never)
    const user = userEvent.setup()
    render(<SignInPage />)
    await user.type(screen.getByLabelText("Email"), "test@example.com")
    await user.type(screen.getByLabelText("Password"), "password123")
    await user.click(screen.getByRole("button", { name: "Sign In" }))

    expect(await screen.findByText("Invalid email or password")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled()
  })

  it("says that the server cannot be reached, and keeps what was typed", async () => {
    // signIn() itself leaves the page then, for one that cannot be reached either.
    ;(getProviders as jest.Mock).mockResolvedValueOnce(null)
    const user = userEvent.setup()
    render(<SignInPage />)
    await user.type(screen.getByLabelText("Email"), "test@example.com")
    await user.type(screen.getByLabelText("Password"), "password123")
    await user.click(screen.getByRole("button", { name: "Sign In" }))

    expect(await screen.findByText(/couldn't reach the server/i)).toBeInTheDocument()
    expect(mockSignIn).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Password")).toHaveValue("password123")
    expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled()
  })

  it("leaves for the dashboard once signed in, session or not", async () => {
    mockSignIn.mockResolvedValue({ ok: true } as never) // and useSession still says no
    const user = userEvent.setup()
    render(<SignInPage />)
    await user.type(screen.getByLabelText("Email"), "test@example.com")
    await user.type(screen.getByLabelText("Password"), "password123")
    await user.click(screen.getByRole("button", { name: "Sign In" }))
    expect(await screen.findByText("Loading...")).toBeInTheDocument()
  })

  it("greets who has just made an account", () => {
    const greeting = "Your account is ready. Sign in to start."
    const { unmount } = render(<SignInPage />)
    expect(screen.queryByText(greeting)).not.toBeInTheDocument()
    unmount()

    mockSearch = "registered=true"
    render(<SignInPage />)
    expect(screen.getByRole("status")).toHaveTextContent(greeting)
  })

  describe("Full Integration", () => {
    it("should render complete signin form", () => {
      const { container } = render(<SignInPage />)

      expect(screen.getByText("Welcome Back")).toBeInTheDocument()
      expect(screen.getByPlaceholderText("you@example.com")).toBeInTheDocument()
      expect(screen.getByPlaceholderText("••••••••")).toBeInTheDocument()

      const submitButton = screen.getAllByRole("button").find(btn => btn.textContent?.includes("Sign In"))
      expect(submitButton).toBeInTheDocument()
      expect(screen.getByText("Sign up")).toBeInTheDocument()
    })
  })
})
