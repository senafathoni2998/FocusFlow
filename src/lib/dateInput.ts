/**
 * Parse a date input into a Date anchored at LOCAL midnight.
 *
 * `new Date("YYYY-MM-DD")` parses as UTC midnight, which shifts the day
 * backwards in negative-offset timezones. Building from parts preserves the
 * calendar day the user picked. Full ISO strings (with a time) are parsed as-is.
 * What is no date, like the 31st of February, gives null.
 */
export function parseDateInput(input?: string | null): Date | null {
  if (!input) return null
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input)
  if (bare) {
    const [year, month, day] = bare.slice(1).map(Number)
    const d = new Date(year, month - 1, day)
    return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? d : null
  }
  const d = new Date(input)
  return isNaN(d.getTime()) ? null : d
}

/** For an <input type="date"> in a form: its browser says so when a year was mistyped. */
export const POSSIBLE = { min: "1900-01-01", max: "9999-12-31" }

/** Nothing starts after it is due: it would be hidden until then. */
export const startBy = (start: Date | null, due: Date | null) => (start && due && start > due ? due : start)
