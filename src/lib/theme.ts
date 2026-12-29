import { cookies } from "next/headers"

/**
 * Light or dark, if this browser was told. In a cookie, so that the first page that the
 * server sends has it, and does not flash in the other. Undefined: as on the device.
 */
export async function chosenTheme() {
  const theme = (await cookies()).get("theme")?.value
  return theme === "light" || theme === "dark" ? theme : undefined
}
