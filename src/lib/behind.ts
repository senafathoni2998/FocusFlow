/**
 * Put everything else on the page out of reach while `self` is in front of it, but for
 * what says `data-over-modals`. Returns how to undo that.
 */
export function putBehind(self: Element) {
  const page = [...document.body.children].filter(
    (el) => el !== self && !el.hasAttribute("inert") && !el.hasAttribute("data-over-modals"),
  )
  page.forEach((el) => el.setAttribute("inert", ""))
  return () => page.forEach((el) => el.removeAttribute("inert"))
}
