import {
  computeNextOccurrence,
  firstDayOf,
  isRecurrenceFreq,
  dayDone,
  laterOccurrences,
  MOST_TIMES,
  recurrenceLabel,
  repeatOf,
  shiftedReminders,
} from "@/lib/recurrence"
import { localDayKey } from "@/lib/habitStats"

const D = (y: number, m: number, d: number) => new Date(y, m, d)
const nextDate = (...asked: Parameters<typeof computeNextOccurrence>) => computeNextOccurrence(...asked)?.date ?? null

describe("computeNextOccurrence", () => {
  it("daily adds interval days", () => {
    expect(nextDate({ freq: "daily", interval: 1 }, D(2026, 6, 15))).toEqual(D(2026, 6, 16))
    expect(nextDate({ freq: "daily", interval: 3 }, D(2026, 6, 15))).toEqual(D(2026, 6, 18))
  })

  it("weekly adds interval weeks when no byWeekday", () => {
    expect(nextDate({ freq: "weekly", interval: 1 }, D(2026, 6, 15))).toEqual(D(2026, 6, 22))
  })

  it("weekly with byWeekday finds the next matching weekday", () => {
    // Jul 15 2026 is a Wednesday; next Monday (1) is Jul 20.
    expect(nextDate({ freq: "weekly", byWeekday: [1] }, D(2026, 6, 15))).toEqual(D(2026, 6, 20))
  })

  it("monthly adds interval months", () => {
    expect(nextDate({ freq: "monthly", interval: 1 }, D(2026, 6, 15))).toEqual(D(2026, 7, 15))
  })

  it("yearly adds interval years", () => {
    expect(nextDate({ freq: "yearly", interval: 1 }, D(2026, 6, 15))).toEqual(D(2027, 6, 15))
  })

  it("monthly-on-the-31st does not drift: clamps in short months but recovers", () => {
    // Anchored Jan 31 2026; each roll computes from the ORIGINAL anchor.
    const rule = (completedCount: number) => ({
      freq: "monthly",
      interval: 1,
      anchorMode: "due",
      anchorDate: D(2026, 0, 31),
      completedCount,
    })
    // completing the Jan 31 occurrence (n=1) -> Feb 28 (clamped)
    expect(nextDate(rule(0), D(2026, 0, 31))).toEqual(D(2026, 1, 28))
    // completing the Feb 28 occurrence (n=2) -> Mar 31 (RECOVERS, not Mar 28)
    expect(nextDate(rule(1), D(2026, 1, 28))).toEqual(D(2026, 2, 31))
    // (n=3) -> Apr 30 (clamped again)
    expect(nextDate(rule(2), D(2026, 2, 31))).toEqual(D(2026, 3, 30))
  })

  it("yearly-on-Feb-29 recovers on the next leap year", () => {
    const rule = (completedCount: number) => ({
      freq: "yearly",
      interval: 1,
      anchorMode: "due",
      anchorDate: D(2024, 1, 29), // leap day
      completedCount,
    })
    expect(nextDate(rule(0), D(2024, 1, 29))).toEqual(D(2025, 1, 28)) // clamp
    expect(nextDate(rule(3), D(2027, 1, 28))).toEqual(D(2028, 1, 29)) // recover (2028 leap)
  })

  it("ignores the anchor in completion mode (rolls from the completion date)", () => {
    const next = nextDate(
      { freq: "monthly", interval: 1, anchorMode: "completion", anchorDate: D(2026, 0, 31), completedCount: 5 },
      D(2026, 2, 10), // completed on Mar 10
    )
    expect(next).toEqual(D(2026, 3, 10)) // Apr 10, from the completion date
  })

  describe("of a task that was put on another day for once, stays with the series", () => {
    // The fourth Monday since December 7th, and the second 25th since November.
    const mondays = { freq: "weekly", interval: 1, anchorDate: D(2026, 11, 7), completedCount: 3 }
    const the25th = { freq: "monthly", interval: 1, anchorDate: D(2026, 10, 25), completedCount: 1 }
    const every2nd = { ...mondays, interval: 2, completedCount: 1 } // December 21st

    it.each([
      ["a Monday where it was", mondays, D(2026, 11, 28), D(2027, 0, 4)],
      ["a Monday done on Wednesday", mondays, D(2026, 11, 30), D(2027, 0, 4)],
      ["a Monday done the Saturday before", mondays, D(2026, 11, 26), D(2027, 0, 4)],
      ["a Monday done after the next one", mondays, D(2027, 0, 5), D(2027, 0, 11)],
      ["a Monday done on the next one", mondays, D(2027, 0, 4), D(2027, 0, 11)],
      ["every second Monday done on Tuesday", every2nd, D(2026, 11, 22), D(2027, 0, 4)],
      ["the 25th done on the 28th", the25th, D(2026, 11, 28), D(2027, 0, 25)],
      ["the 25th done on the 20th", the25th, D(2026, 11, 20), D(2027, 0, 25)],
      ["the 25th done a month late", the25th, D(2027, 0, 27), D(2027, 1, 25)],
      // Yesterday's is not to be caught up on when it was put on today.
      ["a daily one", { ...mondays, freq: "daily" }, D(2026, 11, 28), D(2026, 11, 29)],
    ])("%s", (_, rule, from, next) => {
      expect(nextDate(rule, from)).toEqual(next)
    })
  })

  describe("on days of the week", () => {
    const TUE_THU = { freq: "weekly", byWeekday: [4, 2], anchorDate: D(2026, 11, 29) } // a Tuesday
    const everyOther = { ...TUE_THU, interval: 2 }

    it.each([
      ["the next one of the same week", TUE_THU, D(2026, 11, 29), D(2026, 11, 31)],
      ["then the first of the next", TUE_THU, D(2026, 11, 31), D(2027, 0, 5)],
      ["after one that was put off, too", TUE_THU, D(2026, 11, 30), D(2026, 11, 31)],
      ["every other week: both days of the same one", everyOther, D(2026, 11, 29), D(2026, 11, 31)],
      ["and none of the week after it", everyOther, D(2026, 11, 31), D(2027, 0, 12)],
      ["also when it was put off into that week", everyOther, D(2027, 0, 6), D(2027, 0, 12)],
      ["Sunday is the first day of a week", { ...everyOther, byWeekday: [0, 2] }, D(2026, 11, 29), D(2027, 0, 10)],
      ["without a first date, from the last", { ...everyOther, anchorDate: null }, D(2026, 11, 31), D(2027, 0, 12)],
    ])("%s", (_, rule, from, next) => expect(nextDate(rule, from)).toEqual(next))
  })

  describe("every few days", () => {
    const third = { freq: "daily", interval: 3, anchorDate: D(2026, 11, 1), completedCount: 2 } // the 7th
    it("stays with the series after one that was put off", () => {
      expect(nextDate(third, D(2026, 11, 7))).toEqual(D(2026, 11, 10))
      expect(nextDate(third, D(2026, 11, 8))).toEqual(D(2026, 11, 10))
    })
  })

  describe("of a daily one that is late", () => {
    const daily = { freq: "daily", anchorDate: D(2026, 11, 1), completedCount: 19 }
    const TODAY = D(2026, 11, 28)

    it("is after today: the days that were missed are over", () => {
      expect(computeNextOccurrence(daily, D(2026, 11, 20), TODAY)).toEqual({ date: D(2026, 11, 29), number: 20 })
      expect(nextDate({ ...daily, interval: 3, completedCount: 6 }, D(2026, 11, 19), TODAY)).toEqual(D(2026, 11, 31))
    })
    it("is the day after its own when it was done before its time", () => {
      expect(nextDate(daily, D(2026, 11, 30), TODAY)).toEqual(D(2026, 11, 31))
    })
    it("does not go for the others: a rent that was missed is still to be paid", () => {
      expect(nextDate({ freq: "monthly", anchorDate: D(2026, 9, 1) }, D(2026, 9, 1), TODAY)).toEqual(D(2026, 10, 1))
    })
  })

  it("falls back to from-based rolls when no anchor is stored (legacy rules)", () => {
    expect(nextDate({ freq: "monthly", interval: 1 }, D(2026, 0, 31))).toEqual(D(2026, 1, 28))
  })

  it("defaults interval to 1 when missing/invalid", () => {
    expect(nextDate({ freq: "daily" }, D(2026, 6, 15))).toEqual(D(2026, 6, 16))
    expect(nextDate({ freq: "daily", interval: 0 }, D(2026, 6, 15))).toEqual(D(2026, 6, 16))
  })

  it("returns null past 'until'", () => {
    expect(nextDate({ freq: "daily", until: D(2026, 6, 15) }, D(2026, 6, 15))).toBeNull()
    expect(nextDate({ freq: "daily", until: D(2026, 6, 20) }, D(2026, 6, 15))).toEqual(D(2026, 6, 16))
  })

  it("returns null when the count limit is reached", () => {
    expect(nextDate({ freq: "daily", count: 3, completedCount: 2 }, D(2026, 6, 15))).toBeNull()
    expect(nextDate({ freq: "daily", count: 3, completedCount: 1 }, D(2026, 6, 15))).toEqual(D(2026, 6, 16))
  })

  it("unknown freq returns null", () => {
    expect(nextDate({ freq: "bogus" }, D(2026, 6, 15))).toBeNull()
  })
})

it("keeps to its weeks when it was moved to before the first of them", () => {
  const rule = { freq: "weekly", interval: 2, byWeekday: [2], anchorDate: D(2026, 11, 29) }
  expect(nextDate(rule, D(2026, 11, 21))).toEqual(D(2026, 11, 29))
  expect(nextDate(rule, D(2026, 11, 14))).toEqual(D(2026, 11, 15)) // counted backwards
})

describe("a date that is centuries away", () => {
  it.each([
    ["daily", 2, new Date(9999, 0, 2)],
    ["weekly", 1, new Date(9999, 0, 4)],
    ["monthly", 1, new Date(9999, 1, 1)],
    ["yearly", 1, new Date(10000, 0, 1)],
  ])("takes no longer than tomorrow: %s", (freq, interval, next) => {
    // Everybody else waits while one request counts through the days.
    const rule = { freq, interval, anchorDate: new Date(1900, 0, 1), completedCount: 0 }
    const from = performance.now()
    expect(computeNextOccurrence(rule, new Date(9999, 0, 1))).toMatchObject({ date: next })
    expect(performance.now() - from).toBeLessThan(300)
  })

  it("is not followed through every day until now", () => {
    const rule = { freq: "daily", interval: 1, anchorDate: null }
    expect(laterOccurrences(rule, new Date(100, 0, 1), new Date(2027, 0, 1))).toHaveLength(MOST_TIMES)
  })
})

it("what is finished before four at night is done on the day that is just over", () => {
  const day = (hour: number, minute: number) => dayDone(new Date(2026, 11, 28, hour, minute))
  expect([day(0, 0), day(3, 59)]).toEqual([new Date(2026, 11, 27), new Date(2026, 11, 27)])
  expect([day(4, 0), day(23, 59)]).toEqual([new Date(2026, 11, 28), new Date(2026, 11, 28)])
})

describe("laterOccurrences", () => {
  const days = (rule: object, from: Date, until: Date) =>
    laterOccurrences({ freq: "weekly", ...rule }, from, until).map((d) => `${d.getMonth() + 1}/${d.getDate()}`)
  const [mon, end] = [new Date(2026, 11, 28), new Date(2027, 0, 25)]

  it("has every date after this one, the last day included", () => {
    expect(days({ anchorDate: mon }, mon, end)).toEqual(["1/4", "1/11", "1/18", "1/25"])
    expect(days({ freq: "daily" }, mon, new Date(2026, 11, 31))).toEqual(["12/29", "12/30", "12/31"])
  })

  describe("of one that is late, as if it were done today", () => {
    const [due, today] = [new Date(2026, 11, 20), new Date(2026, 11, 29)]
    const late = (rule: object, from = due) =>
      laterOccurrences({ freq: "daily", anchorDate: due, ...rule }, from, new Date(2027, 0, 6), today).map(localDayKey)

    it("still has as many times left as it had", () => {
      expect(late({ count: 3 })).toEqual(["2026-12-30", "2026-12-31"])
    })

    it("counts from today what is counted from the day it is finished", () => {
      expect(late({ interval: 3, anchorMode: "completion" })).toEqual(["2027-01-01", "2027-01-04"])
      expect(late({ freq: "weekly", anchorMode: "completion" })).toEqual(["2027-01-05"])
      // Not late: it will be done on its day.
      expect(late({ interval: 3, anchorMode: "completion" }, new Date(2026, 11, 31))).toEqual(["2027-01-03", "2027-01-06"])
    })

    it("keeps a week and a month where they are", () => {
      expect(late({ freq: "weekly" })).toEqual(["2026-12-27", "2027-01-03"])
    })

    // What Upcoming shows is what happens when it is ticked off.
    it.each([
      { freq: "daily", count: 3 },
      { freq: "daily", interval: 2 },
      { freq: "daily", interval: 4, anchorMode: "completion" },
      { freq: "weekly", byWeekday: [1, 4] },
      { freq: "monthly" },
    ])("begins where finishing it today leads to (%j)", (rule) => {
      const like = { anchorDate: due, ...rule }
      const next = computeNextOccurrence(like, rule.anchorMode === "completion" ? today : due, today)!.date
      expect(laterOccurrences(like, due, new Date(2027, 1, 28), today)[0]).toEqual(next)
    })
  })

  it("gives only what is from a certain day on when it is told to, and is the same then", () => {
    let seed = 1
    const upTo = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const some = <T,>(...of: T[]) => of[upTo(of.length)]
    for (let i = 0; i < 3000; i++) {
      const anchorDate = new Date(2020, upTo(84), 1 + upTo(31))
      const rule = {
        freq: some("daily", "weekly", "weekly", "monthly", "yearly"), interval: 1 + upTo(4), anchorDate,
        byWeekday: [0, 1, 2, 3, 4, 5, 6].filter(() => upTo(3) === 0), anchorMode: some("due", "due", "completion"),
        completedCount: upTo(6), count: some(null, null, 1 + upTo(200)), until: some(null, null, new Date(2026, upTo(24), 15)),
      }
      if (rule.freq !== "weekly") rule.byWeekday = []
      // Where it stands: on its day, or put off, or done sooner.
      const from = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate() + upTo(3) * upTo(20) - upTo(3))
      const today = new Date(2026, 11, 28)
      const since = some(today, new Date(2026, 11, 29), new Date(2026, 5, 1))
      const until = new Date(2027, 0, 25)
      const all = laterOccurrences(rule, from, until, today)
      if (all.length === MOST_TIMES) continue // it never got there
      expect([i, rule, from, laterOccurrences(rule, from, until, today, since)]).toEqual([i, rule, from, all.filter((d) => d >= since)])
    }
  })

  it("gets there from the year 1900 as well, and at once", () => {
    const due = new Date(1900, 0, 1)
    const today = new Date(2026, 11, 28)
    const rule = { freq: "weekly", byWeekday: [0, 1, 2, 3, 4, 5, 6], anchorDate: due }
    const from = performance.now()
    for (let i = 0; i < 300; i++) expect(laterOccurrences(rule, due, new Date(2027, 0, 25), today, today)).toHaveLength(29)
    expect(performance.now() - from).toBeLessThan(600) // 2 seconds if it goes day by day, for a third of it
  })

  it("goes on with the series after one that was put off", () => {
    expect(days({ anchorDate: mon }, new Date(2026, 11, 30), end)).toEqual(["1/4", "1/11", "1/18", "1/25"])
  })

  it("ends with the series", () => {
    expect(days({ anchorDate: mon, count: 3 }, mon, end)).toEqual(["1/4", "1/11"])
    expect(days({ anchorDate: mon, until: new Date(2027, 0, 11) }, mon, end)).toEqual(["1/4", "1/11"])
    expect(days({ freq: "nonsense" }, mon, end)).toEqual([])
  })
})

describe("recurrenceLabel", () => {
  it.each([
    [{ freq: "daily" }, "Daily"],
    [{ freq: "weekly", interval: 1, byWeekday: [] }, "Weekly"],
    [{ freq: "weekly", interval: 2 }, "Every 2 weeks"],
    [{ freq: "monthly", interval: 3 }, "Every 3 months"],
    [{ freq: "weekly", byWeekday: [4, 2] }, "Tue, Thu"],
    [{ freq: "weekly", byWeekday: [5, 1, 2, 3, 4] }, "Weekdays"],
    [{ freq: "weekly", interval: 2, byWeekday: [1] }, "Every 2 weeks: Mon"],
    [{ freq: "nonsense" }, "Repeats"],
  ])("%j", (rule, label) => expect(recurrenceLabel(rule)).toBe(label))
})

describe("firstDayOf", () => {
  it("is the day itself if it is one of them, or the next that is", () => {
    expect(firstDayOf([2, 4], "2026-12-29")).toBe("2026-12-29")
    expect(firstDayOf([2, 4], "2026-12-28")).toBe("2026-12-29")
    expect(firstDayOf([1], "2026-12-29")).toBe("2027-01-04")
    expect(firstDayOf([], "2026-12-28")).toBe("2026-12-28")
  })
})

describe("repeatOf", () => {
  it("is what can be set about a rule, with how many more times it comes", () => {
    expect(repeatOf({ freq: "weekly", interval: 2, byWeekday: [2], until: "2027-03-01T00:00", count: 10, completedCount: 4 })).toEqual({
      freq: "weekly", interval: 2, byWeekday: [2], anchorMode: "due", until: "2027-03-01", times: 6,
    })
    expect(repeatOf({ freq: "daily" })).toEqual({
      freq: "daily", interval: 1, byWeekday: [], anchorMode: "due", until: null, times: null,
    })
    expect(repeatOf(null)).toBeNull()
  })
})

describe("isRecurrenceFreq", () => {
  it("validates freq strings", () => {
    expect(isRecurrenceFreq("daily")).toBe(true)
    expect(isRecurrenceFreq("yearly")).toBe(true)
    expect(isRecurrenceFreq("bogus")).toBe(false)
    expect(isRecurrenceFreq(null)).toBe(false)
  })
})

describe("shiftedReminders", () => {
  it("goes by when a reminder was to ring before it was put off", () => {
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 6, day, hour, minute)
    expect(shiftedReminders([{ id: "r", triggerAt: at(15, 9, 10), snoozedFrom: at(15, 9) }], D(2026, 6, 15), D(2026, 6, 16))).toEqual([
      { id: "r", triggerAt: at(16, 9) },
    ])
  })

  it("moves each reminder by the same delta the task's date moved", () => {
    // Due 15 Jun, reminder 20 minutes before it. Rolling to 16 Jun must keep the
    // reminder 20 minutes before the NEW due date, not leave it on the 15th.
    const due = new Date(2026, 5, 15, 9, 0)
    const next = new Date(2026, 5, 16, 9, 0)
    const reminders = [{ id: "r1", triggerAt: new Date(2026, 5, 15, 8, 40) }]

    expect(shiftedReminders(reminders, due, next)).toEqual([
      { id: "r1", triggerAt: new Date(2026, 5, 16, 8, 40) },
    ])
  })

  it("shifts every reminder on the task, preserving their spacing", () => {
    const due = new Date(2026, 5, 15, 9, 0)
    const next = new Date(2026, 5, 22, 9, 0) // weekly
    const reminders = [
      { id: "r1", triggerAt: new Date(2026, 5, 14, 9, 0) }, // a day before
      { id: "r2", triggerAt: new Date(2026, 5, 15, 8, 30) }, // 30 min before
    ]

    expect(shiftedReminders(reminders, due, next)).toEqual([
      { id: "r1", triggerAt: new Date(2026, 5, 21, 9, 0) },
      { id: "r2", triggerAt: new Date(2026, 5, 22, 8, 30) },
    ])
  })

  it("accepts ISO strings as well as Dates", () => {
    const out = shiftedReminders(
      [{ id: "r1", triggerAt: new Date(2026, 5, 15, 8, 40).toISOString() }],
      new Date(2026, 5, 15, 9, 0),
      new Date(2026, 5, 16, 9, 0),
    )
    expect(out).toEqual([{ id: "r1", triggerAt: new Date(2026, 5, 16, 8, 40) }])
  })

  it("is a no-op when there is nothing to shift", () => {
    const due = new Date(2026, 5, 15)
    expect(shiftedReminders([], due, new Date(2026, 5, 16))).toEqual([])
    expect(shiftedReminders(undefined, due, new Date(2026, 5, 16))).toEqual([])
    // No previous reference date: the offset is undefined, so leave them alone.
    expect(shiftedReminders([{ id: "r1", triggerAt: due }], null, new Date(2026, 5, 16))).toEqual([])
    // Same date in and out.
    expect(shiftedReminders([{ id: "r1", triggerAt: due }], due, due)).toEqual([])
  })
})
