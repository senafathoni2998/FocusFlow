/** The server only knows what day it is here from what this leaves in the cookie. */
import { render } from "@testing-library/react"
import { usePathname } from "next/navigation"
import UtcOffset from "@/components/UtcOffset"

const clockIs = (minutesAhead: number) =>
  jest.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(-minutesAhead)

afterEach(() => jest.restoreAllMocks())

it("says how far ahead of UTC the clock is here, and again on every page", () => {
  ;(usePathname as jest.Mock).mockReturnValue("/tasks")
  clockIs(420)
  const { rerender } = render(<UtcOffset />)
  expect(document.cookie).toContain("utc-offset=420")

  clockIs(-300) // landed in New York, with the page still open
  ;(usePathname as jest.Mock).mockReturnValue("/habits")
  rerender(<UtcOffset />)
  expect(document.cookie).toContain("utc-offset=-300")
})
