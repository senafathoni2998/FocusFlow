import { test as base, type Page } from "@playwright/test"

export * from "@playwright/test"

/**
 * A page that is only there once it is whole.
 *
 * What takes the server longer comes in a hidden box at the end of the page, and is moved
 * to its place from there. On a slow machine it is there twice for a moment, and whatever
 * looks for it by its text finds two.
 */
export function whole(page: Page): Page {
  const { goto, reload } = page
  const settled = () => page.waitForFunction(() => !document.querySelector("body > [hidden][id^='S:']"))
  page.goto = async (...to) => {
    const answer = await goto.apply(page, to)
    await settled()
    return answer
  }
  page.reload = async (...how) => {
    const answer = await reload.apply(page, how)
    await settled()
    return answer
  }
  return page
}

export const test = base.extend({ page: ({ page }, use) => use(whole(page)) })
