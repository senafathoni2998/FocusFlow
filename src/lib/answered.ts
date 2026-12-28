import { unstable_isUnrecognizedActionError } from "next/navigation"

export const UNREACHABLE = "Couldn't reach the server. Check your connection and try again."
/** Every build gives the server actions other names, and an open page knows the old. */
const OUTDATED = "FocusFlow was updated since you opened this page. Reload the page and try again."

/**
 * What a server action answers. When it cannot be reached at all, an error like any
 * other: the action itself rejects then, and whatever waited for it kept waiting.
 *
 * Never call router.refresh() after `unreachable`. That needs the server too, and
 * without it Next loads the whole page anew, which leaves the browser's own "no
 * internet" page where the app was. For an updated server it would load the new one,
 * without what was typed.
 */
export function answered<T>(action: Promise<T>): Promise<T | { error: string; unreachable: true }> {
  return action.catch((reason) => ({
    error: unstable_isUnrecognizedActionError(reason) ? OUTDATED : UNREACHABLE,
    unreachable: true as const,
  }))
}
