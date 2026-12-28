/** How long a session of each kind is, and how much focus is enough for a day. In minutes. */
export interface FocusSettings {
  focusMin: number
  shortBreakMin: number
  longBreakMin: number
  /** Null: no goal. */
  focusGoalMin: number | null
}

/** For an account that never said otherwise. The database has the same ones. */
export const FOCUS_DEFAULTS: FocusSettings = { focusMin: 25, shortBreakMin: 5, longBreakMin: 15, focusGoalMin: null }

/** The most that each can be. The least is one minute. */
export const FOCUS_MAX = { focusMin: 240, shortBreakMin: 120, longBreakMin: 120, focusGoalMin: 24 * 60 }

/** For a query. */
export const FOCUS_FIELDS = { focusMin: true, shortBreakMin: true, longBreakMin: true, focusGoalMin: true } as const
