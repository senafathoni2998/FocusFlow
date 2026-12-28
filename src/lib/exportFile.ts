/** What a browser and the server both say about an export file that is to be imported. */

export const IMPORT_MAX_BYTES = 20 * 1024 * 1024
export const TOO_LARGE = "The file is larger than 20 MB."
export const NOT_AN_EXPORT = "This is not a FocusFlow export."
export const IMPORT_FAILED = "The import failed. Nothing was added."

const KINDS = [
  ["tasks", "task"],
  ["lists", "list"],
  ["tags", "tag"],
  ["habits", "habit"],
  ["goals", "goal"],
  ["focusSessions", "focus session"],
  ["savedFilters", "saved view"],
] as const

export type Counts = Record<(typeof KINDS)[number][0], number>

export const noCounts = () => Object.fromEntries(KINDS.map(([kind]) => [kind, 0])) as Counts

export interface Imported {
  added: Counts
  already: Counts
  /** Entries of the file that made no sense. */
  unreadable: number
}

/** "12 tasks, 1 list", or nothing at all. */
export const countsText = (counts: Counts) =>
  KINDS.flatMap(([kind, one]) => (counts[kind] ? [`${counts[kind]} ${one}${counts[kind] === 1 ? "" : "s"}`] : [])).join(", ")

/** How many of each a file holds, or null when it is something else. */
export function countsOf(data: unknown): Counts | null {
  const file = data as Record<string, unknown> | null
  if (file?.formatVersion !== 1 || !Array.isArray(file.tasks)) return null
  return Object.fromEntries(
    KINDS.map(([kind]) => [kind, Array.isArray(file[kind]) ? (file[kind] as unknown[]).length : 0]),
  ) as Counts
}
