import { cookies, headers } from "next/headers"
import { format } from "date-fns"
import { localDayKey } from "@/lib/habitStats"

/**
 * The clock on the user's wall.
 *
 * The server's own is in UTC, and "today" is a question about the user's: in
 * Jakarta, the first seven hours of every day were still the day before here.
 *
 * So every request says how many minutes ahead of UTC its clock is, the phone in a
 * header and a browser in a cookie (see UtcOffset.tsx). It is not kept with the
 * account: people travel, and nobody is told about "today" without asking.
 */
export interface UserClock {
  /**
   * What it shows now, in the LOCAL getters of the date: that is where the date
   * functions here look. Good for days and hours, but not that moment any more.
   */
  now: Date
  /** What it showed at `moment`. */
  at(moment: Date): Date
  /** The other way round: the moment at which it shows `shown`. */
  momentOf(shown: Date): Date
}

export async function userClock(): Promise<UserClock> {
  const ahead = await minutesAhead()
  if (ahead === undefined) return { now: new Date(), at: (d) => d, momentOf: (d) => d }

  // Field by field, because the server need not be in UTC either, and where it is
  // may have a summer time of its own.
  const at = (moment: Date) => {
    const d = new Date(moment.getTime() + ahead * 60_000)
    return new Date(
      d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(),
      d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds(),
    )
  }
  const momentOf = (d: Date) =>
    new Date(
      Date.UTC(
        d.getFullYear(), d.getMonth(), d.getDate(),
        d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds(),
      ) - ahead * 60_000,
    )
  return { now: at(new Date()), at, momentOf }
}

/** Undefined if the client did not say, like an app from before this. */
async function minutesAhead(): Promise<number | undefined> {
  try {
    const said = (await headers()).get("x-utc-offset") ?? (await cookies()).get("utc-offset")?.value
    // More than a day is nonsense. NaN is not less, either.
    return said && Math.abs(Number(said)) <= 24 * 60 ? Number(said) : undefined
  } catch {
    return undefined // not in a request
  }
}

/**
 * A due date on its way to a browser. It names no time zone, so whoever reads it gets
 * the same day. The midnight that is kept here is the evening before in New York.
 */
export function dayForBrowser(due: Date | null): string | null {
  return due && `${localDayKey(due)}T00:00`
}

/** Both dates of a task. */
export const datesForBrowser = (task: { dueDate: Date | null; startDate: Date | null }) => ({
  dueDate: dayForBrowser(task.dueDate),
  startDate: dayForBrowser(task.startDate),
})

/**
 * A moment on its way to a browser, as the time it was where the user is. It names no
 * time zone either, or this server and the browser would put it on different days.
 */
export function timeForBrowser(moment: Date | null, clock: UserClock): string | null {
  return moment && format(clock.at(moment), "yyyy-MM-dd'T'HH:mm:ss")
}
