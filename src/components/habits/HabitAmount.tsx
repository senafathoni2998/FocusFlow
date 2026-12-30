"use client"

import { useState } from "react"
import type { CheckIn, Habit } from "@/types/habit"
import AmountField from "@/components/ui/AmountField"
import Modal from "@/components/ui/Modal"
import { MOST_COUNTED, readNumber } from "@/lib/amounts"
import { afterCheckIn } from "@/lib/habitStats"
import { useT } from "@/lib/i18n/client"

interface HabitAmountProps {
  habit: Habit
  /** What `day` has come to so far. */
  amount: number
  day: string
  onCheckIn: (by: CheckIn, day: string) => void
}

/** "1,250/2,000 ml", which opens a box to type an amount in. The buttons beside it count one at a time. */
export default function HabitAmount(props: HabitAmountProps) {
  const { habit, amount } = props
  const t = useT()
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="py-1 tabular-nums text-left underline decoration-dotted underline-offset-4 hover:text-primary-700"
      >
        {t.number(amount)}/{t.number(habit.targetAmount ?? 1)} {habit.unit}
        <span className="sr-only"> {t("Enter an amount")}</span>
      </button>
      {open && (
        // At the top of a phone, or the keyboard would lie on the buttons.
        <Modal label={habit.name} onClose={() => setOpen(false)} className="max-w-sm p-6 self-start sm:self-auto">
          <AmountForm {...props} onClose={() => setOpen(false)} />
        </Modal>
      )}
    </>
  )
}

function AmountForm({ habit, onCheckIn, onClose, ...now }: HabitAmountProps & { onClose: () => void }) {
  const t = useT()
  // As it was when the box was opened: the day can end meanwhile.
  const [{ amount, day }] = useState(now)
  const [typed, setTyped] = useState("")
  const n = readNumber(typed, t.language) ?? -1
  const canBe = n >= 0 && n <= MOST_COUNTED
  /** In full, for what is on a button is what one agrees to. */
  const said = (value: number, decimals?: number) => `${t.number(value, decimals)} ${habit.unit ?? ""}`.trim()
  const label = habit.unit ? `${t("Amount")} (${habit.unit})` : t("Amount")

  const count = (by: CheckIn) => {
    onCheckIn(by, day)
    onClose()
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        count({ delta: n })
      }}
      className="space-y-3"
    >
      <h2 className="text-lg font-bold text-gray-900 break-words">
        <span aria-hidden="true">{habit.icon}</span> {habit.name}
      </h2>
      <p className="text-sm text-gray-600">
        {t("{amount} of {target} so far", { amount: t.number(amount), target: said(habit.targetAmount ?? 1) })}
      </p>
      <AmountField id="habit-amount" label={label} autoFocus value={typed} onChange={setTyped} />
      <button
        type="submit"
        disabled={!canBe || n === 0}
        className="w-full px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50"
      >
        {canBe && n > 0 ? t("Add, makes {amount}", { amount: said(afterCheckIn(amount, { delta: n }), 6) }) : t("Add")}
      </button>
      {amount > 0 && (
        <button
          type="button"
          disabled={!canBe}
          onClick={() => count({ amount: n })}
          className="w-full px-4 py-2 bg-gray-100 text-gray-800 rounded-lg hover:bg-gray-200 transition disabled:opacity-50"
        >
          {canBe ? t("Make it {amount}", { amount: said(n, 6) }) : t("Make it this much")}
        </button>
      )}
      <button type="button" onClick={onClose} className="w-full px-4 py-2 text-gray-600 hover:text-gray-900 transition">
        {t("Cancel")}
      </button>
    </form>
  )
}
