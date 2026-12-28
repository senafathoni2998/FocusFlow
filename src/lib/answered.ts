export const UNREACHABLE = "Couldn't reach the server. Check your connection and try again."

/**
 * What a server action answers. When it cannot be reached at all, an error like any
 * other: the action itself rejects then, and whatever waited for it kept waiting.
 *
 * Never call router.refresh() after `unreachable`. That needs the server too, and
 * without it Next loads the whole page anew, which leaves the browser's own "no
 * internet" page where the app was.
 */
export function answered<T>(action: Promise<T>): Promise<T | { error: string; unreachable: true }> {
  return action.catch(() => ({ error: UNREACHABLE, unreachable: true as const }))
}
