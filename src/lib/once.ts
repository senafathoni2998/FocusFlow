import type { KeyboardEvent, MouseEvent } from "react"

/**
 * For the button of a line that goes away when it is used. The next line moves up to
 * under the mouse, and takes the focus: a double click, or a key that is held down, is
 * not to do the same to that one.
 */
export const once = (act: () => void) => ({
  onClick: (e: MouseEvent) => {
    if (e.detail < 2) act()
  },
  onKeyDown: (e: KeyboardEvent) => {
    if (e.repeat && e.key === "Enter") e.preventDefault()
  },
})
