import type { Translator } from "@/lib/i18n"

/** What a browser and the server both say about an export file that is to be imported. */

export const IMPORT_MAX_BYTES = 20 * 1024 * 1024
export const TOO_LARGE = "The file is larger than 20 MB."
export const NOT_AN_EXPORT = "This is not a FocusFlow export."
export const IMPORT_FAILED = "The import failed. Nothing was added."

/** What there can be in it, and how so many of each are said. */
const SAID = {
  tasks: (n: number, t: Translator) => t.count(n, "1 task", "{n} tasks|file"),
  lists: (n: number, t: Translator) => t.count(n, "1 list", "{n} lists"),
  tags: (n: number, t: Translator) => t.count(n, "1 tag", "{n} tags"),
  habits: (n: number, t: Translator) => t.count(n, "1 habit", "{n} habits"),
  goals: (n: number, t: Translator) => t.count(n, "1 goal", "{n} goals"),
  focusSessions: (n: number, t: Translator) => t.count(n, "1 focus session", "{n} focus sessions"),
  savedFilters: (n: number, t: Translator) => t.count(n, "1 saved view", "{n} saved views"),
}
const KINDS = Object.keys(SAID) as (keyof typeof SAID)[]

export type Counts = Record<keyof typeof SAID, number>

export const noCounts = () => Object.fromEntries(KINDS.map((kind) => [kind, 0])) as Counts

export interface Imported {
  added: Counts
  already: Counts
  /** Entries of the file that made no sense. */
  unreadable: number
}

/** "12 tasks, 1 list", or nothing at all. */
export const countsText = (counts: Counts, t: Translator) =>
  KINDS.flatMap((kind) => (counts[kind] ? [SAID[kind](counts[kind], t)] : [])).join(", ")

/** How many of each a file holds, or null when it is something else. */
export function countsOf(data: unknown): Counts | null {
  const file = data as Record<string, unknown> | null
  if (file?.formatVersion !== 1 || !Array.isArray(file.tasks)) return null
  return Object.fromEntries(
    KINDS.map((kind) => [kind, Array.isArray(file[kind]) ? (file[kind] as unknown[]).length : 0]),
  ) as Counts
}
