/** Whole minutes that a session took. */
export function minutesOf(session: { startTime: Date; endTime: Date | null }): number {
  if (!session.endTime) return 0
  return Math.max(0, Math.floor((session.endTime.getTime() - session.startTime.getTime()) / 60_000))
}

/**
 * Focus minutes are derived everywhere as `endTime - startTime` (task `actualMin`,
 * the dashboard's focus tiles, the charts, the AI weekly review) — the `duration`
 * column is the PLANNED length, not the measured one.
 *
 * A client reports the end when it gets to it, which can be long after: a pomodoro
 * started at 17:00 on a laptop that sleeps at 17:05 is completed whenever the lid
 * reopens. Stamping the wall clock at that moment would record a single session
 * lasting hours, and that figure is persisted and never self-corrects.
 *
 * Capping the stamp at the planned duration bounds the damage to something that can
 * never exceed what the user actually asked the timer to run for.
 */
export function cappedEndTime(
  startTime: Date | string,
  durationSeconds: number,
  now: Date = new Date(),
): Date {
  const start = new Date(startTime).getTime()
  if (!Number.isFinite(start)) return now
  // Guard against a missing/absurd duration rather than trusting the column blindly.
  const planned =
    Number.isInteger(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0
  if (planned === 0) return now
  return new Date(Math.min(now.getTime(), start + planned * 1000))
}
