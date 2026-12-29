"use client"

import { useState } from "react"
import { addMonths } from "date-fns"
import { localDayKey } from "@/lib/habitStats"
import {
  dayFor,
  MOST_TIMES,
  RECURRENCE_FREQS,
  RECURRENCE_LABELS,
  simply,
  WEEKDAYS,
  type RecurrenceFreq,
  type Repeat,
} from "@/lib/recurrence"
import { useT } from "@/lib/i18n/client"

interface RepeatFieldsProps {
  /** Of the first field, for its label. */
  id: string
  value: Repeat | null
  /** The day that the task is on, as yyyy-MM-dd, or "". */
  day: string
  /** With the day that goes with it: what repeats has one, and it is one of its days. */
  onChange: (value: Repeat | null, day: string) => void
  /** Of a field. */
  className: string
}

const weekdayOf = (day: string) => new Date(`${day}T00:00`).getDay()

/** How a task repeats: every so often, on which days, and until when. */
export default function RepeatFields({ id, value, day, onChange, className }: RepeatFieldsProps) {
  const t = useT()
  const on = day || localDayKey(new Date())
  const change = (next: Repeat) => onChange(next, dayFor(next, day))
  const small = `${className} !w-20`

  const toggle = (d: number) => {
    const days = value!.byWeekday.length ? value!.byWeekday : [weekdayOf(on)]
    const next = days.includes(d) ? days.filter((other) => other !== d) : [...days, d].sort()
    // None is on the weekday of its date, and so is that day alone.
    change({ ...value!, anchorMode: "due", byWeekday: next.join() === String(weekdayOf(on)) ? [] : next })
  }

  return (
    <div className="space-y-3 text-sm text-gray-700">
      <select
        id={id}
        value={value?.freq ?? ""}
        onChange={(e) => {
          const freq = e.target.value as RecurrenceFreq
          if (!freq) return onChange(null, day)
          change({ ...(value ?? simply(freq)), freq, byWeekday: [] })
        }}
        className={className}
      >
        <option value="">{t("Does not repeat")}</option>
        {RECURRENCE_FREQS.map((f) => (
          <option key={f} value={f}>
            {t(RECURRENCE_LABELS[f])}
          </option>
        ))}
      </select>

      {value && (
        <>
          <div className="flex items-center gap-2">
            {t("Every")}
            <Count
              key={value.freq}
              label={t("Every how many")}
              value={value.interval}
              max={99}
              onChange={(interval) => change({ ...value, interval })}
              className={small}
            />
            {t.unit(value.freq, value.interval)}
          </div>

          {value.freq === "weekly" && (
            <div role="group" aria-label={t("On these days")} className="flex gap-1">
              {WEEKDAYS.map((name, d) => {
                const pressed = value.byWeekday.length ? value.byWeekday.includes(d) : d === weekdayOf(on)
                return (
                  <button
                    key={name}
                    type="button"
                    aria-label={t.weekday(d)}
                    aria-pressed={pressed}
                    onClick={() => toggle(d)}
                    className={`w-8 h-8 rounded-full text-xs font-medium ${
                      pressed ? "bg-primary-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {t(`${name.slice(0, 2)}|day`)}
                  </button>
                )
              })}
            </div>
          )}

          {value.byWeekday.length === 0 && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={value.anchorMode === "completion"}
                onChange={(e) => change({ ...value, anchorMode: e.target.checked ? "completion" : "due" })}
                className="w-4 h-4"
              />
              {t("Count from the day it is finished")}
            </label>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("Ends")}
              value={value.until ? "until" : value.times ? "times" : ""}
              onChange={(e) => {
                const months = value.freq === "daily" || value.freq === "weekly" ? 1 : 12
                change({
                  ...value,
                  until: e.target.value === "until" ? localDayKey(addMonths(new Date(`${on}T00:00`), months)) : null,
                  times: e.target.value === "times" ? 10 : null,
                })
              }}
              className={`${className} !w-auto`}
            >
              <option value="">{t("Never ends")}</option>
              <option value="until">{t("Ends on")}</option>
              <option value="times">{t("Ends after")}</option>
            </select>
            {value.until && (
              <LastDay
                value={value.until}
                min={on}
                onChange={(until) => change({ ...value, until })}
                className={`${className} !w-auto`}
              />
            )}
            {value.times && (
              <>
                <Count
                  label={t("How many more times")}
                  value={value.times}
                  max={MOST_TIMES}
                  onChange={(times) => change({ ...value, times })}
                  className={small}
                />
                {t(value.times === 1 ? "time" : "more times")}
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

interface CountProps {
  label: string
  value: number
  max: number
  onChange: (value: number) => void
  className: string
}

/** A number that is never left empty: on the way from 2 to 3 it is, for a moment. */
function Count({ label, value, max, onChange, className }: CountProps) {
  const [typed, setTyped] = useState(String(value))
  return (
    <input
      type="number"
      aria-label={label}
      min={1}
      max={max}
      value={typed}
      onChange={(e) => {
        setTyped(e.target.value)
        const n = Number(e.target.value)
        if (Number.isInteger(n) && n >= 1 && n <= max) onChange(n)
      }}
      onBlur={() => setTyped(String(value))}
      className={className}
    />
  )
}

/** A date that is not before the first one, as every year is while it is typed. */
function LastDay({ value, min, onChange, className }: { value: string; min: string; onChange: (day: string) => void; className: string }) {
  const t = useT()
  const [typed, setTyped] = useState(value)
  return (
    <input
      type="date"
      aria-label={t("Last day")}
      min={min}
      value={typed}
      onChange={(e) => {
        setTyped(e.target.value)
        if (e.target.value >= min) onChange(e.target.value)
      }}
      onBlur={() => setTyped(value)}
      className={className}
    />
  )
}
