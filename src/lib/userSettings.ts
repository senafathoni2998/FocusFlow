/** How somebody likes things. All times are in minutes. */
export interface UserSettings {
  /** How long a session of each kind is. */
  focusMin: number
  shortBreakMin: number
  longBreakMin: number
  /** How much focus is enough for a day. Null: no goal. */
  focusGoalMin: number | null
  /** Time for tasks on each day of the week, Sunday first. */
  dayMinutes: number[]
}

/** For whoever never said otherwise. The first three are in the database as well. */
export const DEFAULTS: UserSettings = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  focusGoalMin: null,
  dayMinutes: Array(7).fill(4 * 60),
}

/** The most that each can be. The least is one minute. */
export const FOCUS_MAX = { focusMin: 240, shortBreakMin: 120, longBreakMin: 120, focusGoalMin: 24 * 60 }
